// Speed probe only: can a graphics chip run SCNet's LSTMs fast enough to be live?
// One workgroup walks one sequence in one direction; its 64 workers share the hidden units.
const code = (D, half) => `
${half ? "enable f16;" : ""}
alias N = ${half ? "f16" : "f32"}; alias V = vec4<N>;
const D = ${D}u; const IN = ${D / 2}u; const PER = ${D / 64}u;
struct Shape { steps: u32, batch: u32 }
@group(0) @binding(0) var<uniform> shape: Shape;
@group(0) @binding(1) var<storage, read> x: array<V>;
@group(0) @binding(2) var<storage, read> w: array<V>;
@group(0) @binding(3) var<storage, read_write> y: array<N>;
var<workgroup> v: array<V, ${D / 2}>; var<workgroup> h: array<N, ${D}>;
@compute @workgroup_size(64) fn main(@builtin(workgroup_id) g: vec3u, @builtin(local_invocation_index) me: u32) {
  let back = g.y == 1u; var c: array<N, ${D / 64}>;
  for (var s = 0u; s < shape.steps; s++) {
    let t = select(s, shape.steps - 1u - s, back); let base = (g.x * shape.steps + t) * D / 4u;
    if (me < D / 4u) { v[me] = x[base + me]; v[me + D / 4u] = V(h[me*4u], h[me*4u+1u], h[me*4u+2u], h[me*4u+3u]); }
    workgroupBarrier();
    for (var p = 0u; p < PER; p++) {
      let u = me * PER + p; var gate = V(0);
      for (var k = 0u; k < IN; k++) { let i = v[k]; let a = (u * IN + k) * 4u + select(0u, D * IN * 4u, back);
        gate += V(dot(w[a], i), dot(w[a+1u], i), dot(w[a+2u], i), dot(w[a+3u], i)); }
      let q = V(1) / (V(1) + exp(-gate)); c[p] = q.x * c[p] + q.y * tanh(gate.z); let n = q.w * tanh(c[p]);
      h[u] = n; y[((g.x * shape.steps + t) * 2u + g.y) * D + u] = n;
    }
    workgroupBarrier();
  }
}`;
export async function probe(frames) {
  const adapter = await navigator.gpu.requestAdapter(), half = adapter.features.has("shader-f16");
  const device = await adapter.requestDevice({ requiredFeatures: half ? ["shader-f16"] : [] }), F = 57, B = half ? 2 : 4;
  const errors = []; device.onuncapturederror = (e) => errors.push(e.error.message);
  const U = GPUBufferUsage, jobs = [];
  const short = frames / 2 + 1;
  for (const [D, T] of [[128, frames], [256, short]]) {
    const shader = device.createShaderModule({ code: code(D, half) }), said = (await shader.getCompilationInfo()).messages.map((m) => m.lineNum + ": " + m.message);
    if (said.length) throw new Error(said.join("\n"));
    const pipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module: shader } });
    for (const [batch, steps] of [[T, F], [F, T]]) {
      const buffer = (n, usage) => device.createBuffer({ size: Math.ceil(n * B / 16) * 16, usage });
      const shape = device.createBuffer({ size: 16, usage: U.UNIFORM | U.COPY_DST }); device.queue.writeBuffer(shape, 0, new Uint32Array([steps, batch]));
      const list = [shape, buffer(batch * steps * D, U.STORAGE), buffer(2 * D * 4 * D * 2, U.STORAGE), buffer(batch * steps * D * 2, U.STORAGE | U.COPY_SRC)];
      const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: list.map((b, binding) => ({ binding, resource: { buffer: b } })) });
      jobs.push({ pipeline, group, batch, times: 3 });
    }
  }
  const run = async () => {
    const t = performance.now();
    for (let i = 0; i < 3; i++) for (const j of jobs) { const e = device.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(j.pipeline); p.setBindGroup(0, j.group); p.dispatchWorkgroups(j.batch, 2); p.end(); device.queue.submit([e.finish()]); }
    await device.queue.onSubmittedWorkDone(); return Math.round(performance.now() - t);
  };
  const ms = []; for (let i = 0; i < 6; i++) ms.push(await run());
  return { chip: adapter.info.vendor + " " + adapter.info.architecture, half, frames, ms, errors };
}
