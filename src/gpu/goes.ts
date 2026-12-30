import type {Scan} from "../goes/archive";
import {Buffers} from "./compute";
import {bounded, type Hardware} from "./runtime";

export type ImagePreviewResult = {
  dispose(): void;
  draw(
    ctx: CanvasRenderingContext2D,
    scan: Scan,
    y0: number,
    height: number
  ): void;
};

// Each row begins with a presence flag. Preserve valid black pixels and
// leave holes transparent, using the same nearest-neighbor sampling as PNG.
const shader = `
@group(0) @binding(0) var<storage,read> rows:array<u32>;
@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
  return vec4f(select(-1.,3.,i==1u),select(-1.,3.,i==2u),0.,1.);
}
@fragment fn fragment(@builtin(position) pos:vec4f)->@location(0) vec4f {
  let base=3u+u32(pos.y)*rows[0];
  if(rows[base]==0u){return vec4f(0.);}
  let x=u32(pos.x)*rows[1]/rows[2];
  let gray=(rows[base+1u+x/4u]>>((x%4u)*8u))&255u;
  return vec4f(vec3f(f32(gray)/255.),1.);
}`;

export const imagePreview = async (
  hw: Hardware
): Promise<ImagePreviewResult> => {
  const d = hw.device;
  const module = d.createShaderModule({code: shader});
  const format = navigator.gpu.getPreferredCanvasFormat();
  const pipeline = await bounded(
    d.createRenderPipelineAsync({
      layout: "auto",
      vertex: {module, entryPoint: "vertex"},
      fragment: {module, entryPoint: "fragment", targets: [{format}]}
    }),
    5000
  );
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgpu");
  if (!context) {
    throw Error("No GPU canvas");
  }
  context.configure({device: d, format, alphaMode: "premultiplied"});
  let pool: Buffers | undefined;
  let buffer: GPUBuffer;
  let group: GPUBindGroup;
  let packed = new Uint32Array();
  return {
    dispose() {
      pool?.dispose();
      context.unconfigure();
    },
    draw(
      ctx: CanvasRenderingContext2D,
      scan: Scan,
      y0: number,
      height: number
    ) {
      hw.check();
      const {width: w, height: h} = ctx.canvas;
      const stride = 1 + Math.ceil(scan.width / 4);
      const size = 3 + h * stride;
      if (!pool || packed.length < size) {
        if (size * 4 > 32 * 1024 * 1024) {
          throw Error("Preview too large for GPU staging");
        }
        pool?.dispose();
        pool = new Buffers(hw);
        packed = new Uint32Array(size);
        buffer = pool.buffer(packed.byteLength);
        group = pool.bind(pipeline, {0: buffer});
      }
      packRows(packed, scan, y0, height, w, h);
      d.queue.writeBuffer(buffer, 0, packed, 0, size);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const encoder = d.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            loadOp: "clear",
            storeOp: "store"
          }
        ]
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
      d.queue.submit([encoder.finish()]);
      ctx.drawImage(canvas, 0, 0);
    }
  };
};

export const packRows = (
  packed: Uint32Array,
  scan: Pick<Scan, "width" | "rows">,
  y0: number,
  height: number,
  w: number,
  h: number
): void => {
  const stride = 1 + Math.ceil(scan.width / 4);
  packed.set([stride, scan.width, w]);
  const bytes = new Uint8Array(packed.buffer);
  const rows = new DataView(packed.buffer);
  for (let j = 0; j < h; j++) {
    const source = scan.rows.get(y0 + Math.floor((j * height) / h));
    const at = 3 + j * stride;
    rows.setUint32(at * 4, Number(!!source), true);
    if (source) {
      bytes.set(source, (at + 1) * 4);
    }
  }
};
