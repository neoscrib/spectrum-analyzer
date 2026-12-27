import { binRange } from "../model";
import { Buffers } from "./compute";
import {
  bounded,
  choose,
  fallback,
  hardware,
  type Acceleration,
} from "./runtime";
import code from "./plot.wgsl?raw";

const workload = "Spectrum and waterfall";
export interface Geometry {
  width: number;
  chart: number;
  water: number;
  height: number;
  historyHeight: number;
  dpr: number;
  span: number;
  rate: number;
  count: number;
}

export async function openPlot(
  mode: Acceleration,
  g: Geometry,
  palette: number[][],
) {
  const hw = await hardware(mode, workload);
  if (!hw) return;
  const pool = new Buffers(hw);
  try {
    const d = hw.device;
    const canvas = document.createElement("canvas");
    canvas.width = g.width;
    canvas.height = Math.round(g.water + g.height);
    const context = canvas.getContext("webgpu");
    if (!context) throw Error("No GPU canvas");
    const format = navigator.gpu.getPreferredCanvasFormat();
    const module = d.createShaderModule({ code });
    const [update, reduce, render] = await Promise.all([
      pool.kernel(module, "update"),
      pool.kernel(module, "reduce"),
      bounded(
        d.createRenderPipelineAsync({
          layout: "auto",
          vertex: { module, entryPoint: "vertex" },
          fragment: { module, entryPoint: "fragment", targets: [{ format }] },
        }),
        5000,
      ),
    ]);
    hw.check();
    context.configure({ device: d, format, alphaMode: "premultiplied" });
    const rows = Math.ceil(g.historyHeight / Math.round(2 * g.dpr));
    const bounds = new Uint32Array(2 * g.width);
    for (let x = 0; x < g.width; x++)
      bounds.set(binRange(x, g.width, g.count, g.span, g.rate), 2 * x);
    const config = pool.buffer(40),
      bins = pool.buffer(4 * g.count),
      values = pool.buffer(8 * g.count);
    const ranges = pool.upload(bounds),
      lines = pool.buffer(8 * g.width),
      ring = pool.buffer(4 * g.width * rows);
    const colors = pool.upload(
      Uint32Array.from(
        palette,
        ([r, g, b]) => r | (g << 8) | (b << 16) | 0xff000000,
      ),
    );
    const avg = pool.bind(update, { 0: config, 1: bins, 2: values });
    const max = pool.bind(reduce, {
      0: config,
      1: bins,
      2: values,
      3: ranges,
      4: lines,
      5: ring,
      6: colors,
    });
    const display = pool.bind(render, {
      0: config,
      4: lines,
      5: ring,
    });
    let head = 0,
      seeded = false,
      pending = false,
      error: unknown;
    const args = new Uint32Array(10);
    const trial: number[] = [];
    return {
      // Warmup may include a one-off peak. Carry the CPU history and
      // per-bin state across the switch without reinterpreting its colors.
      seed(
        average: Float32Array,
        peaks: Float32Array,
        history: CanvasRenderingContext2D,
      ) {
        const state = new Float32Array(g.count * 2);
        for (let i = 0; i < g.count; i++) {
          state[2 * i] = average[i];
          state[2 * i + 1] = peaks[i];
        }
        const pixels = history.getImageData(
          0,
          0,
          g.width,
          g.historyHeight,
        ).data;
        const rgba = new Uint32Array(pixels.buffer);
        const packed = new Uint32Array(g.width * rows);
        for (let row = 0; row < rows; row++) {
          const at = row * Math.round(2 * g.dpr) * g.width;
          packed.set(rgba.subarray(at, at + g.width), row * g.width);
        }
        d.queue.writeBuffer(values, 0, state);
        d.queue.writeBuffer(ring, 0, packed);
        seeded = true;
      },
      get testing() {
        return trial.length < 8;
      },
      get busy() {
        return pending && !error && !hw.failed;
      },
      draw(
        ctx: CanvasRenderingContext2D,
        left: number,
        top: number,
        data: Float32Array,
        changed: boolean,
        floor: number,
        hold: boolean,
        cpu: number[],
      ) {
        hw.check();
        if (error) throw error;
        if (pending) return false;
        const start = performance.now();
        const encoder = d.createCommandEncoder();
        const first = !seeded;
        if (changed || first) {
          seeded = true;
          head = (head + rows - 1) % rows;
          d.queue.writeBuffer(bins, 0, data as Float32Array<ArrayBuffer>);
          pool.dispatch(encoder, update, avg, Math.ceil(g.count / 128));
        }
        if (changed || !trial.length)
          pool.dispatch(encoder, reduce, max, Math.ceil(g.width / 128));
        args.set([g.width, rows, head, Number(first)]);
        new Float32Array(args.buffer).set(
          [floor, g.chart, g.water, g.height, g.dpr, Number(hold)],
          4,
        );
        d.queue.writeBuffer(config, 0, args);
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: context.getCurrentTexture().createView(),
              loadOp: "clear",
              storeOp: "store",
            },
          ],
        });
        pass.setPipeline(render);
        pass.setBindGroup(0, display);
        pass.draw(3);
        pass.end();
        d.queue.submit([encoder.finish()]);
        ctx.drawImage(canvas, left, top);
        pending = true;
        void bounded(d.queue.onSubmittedWorkDone(), 1000).then(
          () => (pending = false),
          (e) => (error = e),
        );
        // Compare time spent on the UI thread for the same frame dimensions.
        // Both backends submit work asynchronously to the browser compositor.
        if (changed && trial.length < 8) {
          trial.push(performance.now() - start);
          if (trial.length === 8) {
            const median = (a: number[]) => a.slice(1).sort((a, b) => a - b)[3];
            if (!choose(mode, workload, median(cpu), median(trial)))
              return false;
          }
        }
        return true;
      },
      dispose() {
        pool.dispose();
        context.unconfigure();
      },
    };
  } catch (e) {
    pool.dispose();
    fallback(workload, e);
  }
}
