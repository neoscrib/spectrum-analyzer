import {bounded, type Hardware} from "./runtime";

/** Resources owned by one workload. A worker serializes readbacks, so a
 * single staging buffer can be reused across blocks without mapping IQ. */
export class Buffers {
  private buffers: GPUBuffer[] = [];
  private staging: GPUBuffer | undefined;
  readonly device: GPUDevice;
  constructor(readonly hw: Hardware) {
    hw.check();
    this.device = hw.device;
  }
  buffer(
    bytes: number,
    usage = GPUBufferUsage.STORAGE |
      GPUBufferUsage.COPY_DST |
      GPUBufferUsage.COPY_SRC
  ): GPUBuffer {
    const size = alignedBytes(
      bytes,
      this.device.limits.maxStorageBufferBindingSize
    );
    const b = this.device.createBuffer({size, usage});
    this.buffers.push(b);
    return b;
  }
  upload(data: GPUAllowSharedBufferSource & {byteLength: number}): GPUBuffer {
    const b = this.buffer(data.byteLength);
    this.device.queue.writeBuffer(b, 0, data);
    return b;
  }
  bind(
    pipeline: GPUComputePipeline | GPURenderPipeline,
    buffers: Record<number, GPUBuffer>
  ): GPUBindGroup {
    return this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(buffers).map(([key, buffer]) => ({
        binding: Number(key),
        resource: {buffer}
      }))
    });
  }
  kernel(
    module: GPUShaderModule,
    entryPoint: string,
    constants?: Record<string, number>
  ): Promise<GPUComputePipeline> {
    return bounded(
      this.device.createComputePipelineAsync({
        layout: "auto",
        compute: {module, entryPoint, constants: constants ?? {}}
      }),
      5000
    );
  }
  dispatch(
    encoder: GPUCommandEncoder,
    pipeline: GPUComputePipeline,
    group: GPUBindGroup,
    x: number,
    y = 1
  ): void {
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(x, y);
    pass.end();
  }
  async read(
    encoder: GPUCommandEncoder,
    result: GPUBuffer,
    count: number,
    timeout = 100
  ): Promise<Float32Array<ArrayBuffer>> {
    this.hw.check();
    const bytes = count * 4;
    this.staging ??= this.buffer(
      result.size,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
    );
    const target = this.staging;
    encoder.copyBufferToBuffer(result, 0, target, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    // A hung device must release the live worker before its IQ queue fills.
    // Search on the independent GPS worker can afford a longer deadline.
    await bounded(target.mapAsync(GPUMapMode.READ, 0, bytes), timeout);
    try {
      this.hw.check();
      return new Float32Array(target.getMappedRange(0, bytes)).slice();
    } finally {
      target.unmap();
    }
  }
  dispose(): void {
    for (const b of this.buffers) {
      b.destroy();
    }
    this.buffers = [];
    this.staging = undefined;
  }
}

export const alignedBytes = (bytes: number, limit: number): number => {
  const size = Math.ceil(bytes / 4) * 4;
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || size > limit) {
    throw Error("Unsupported GPU buffer size");
  }
  return size;
};
