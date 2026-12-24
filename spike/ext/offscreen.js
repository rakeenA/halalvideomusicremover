const RATE = 44100;
let session;

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== "offscreen") return;
  start(message).then(reply, (error) => reply({ error: String(error?.stack || error) }));
  return true;
});

async function start({ streamId, options }) {
  session?.stop();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
  });
  const context = new AudioContext({ sampleRate: RATE, latencyHint: "playback" });
  await context.audioWorklet.addModule("live-worklet.js");
  const engine = new Worker("engine.js", { type: "module" });
  const ready = new Promise((resolve, reject) => {
    engine.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
    engine.onerror = (event) => reject(new Error(event.message));
  });
  engine.postMessage({ init: options });
  const { delay, info } = await ready;

  const node = new AudioWorkletNode(context, "live", {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: "explicit",
    processorOptions: { delay: Math.round(delay * RATE), record: options.record ?? false },
  });
  const pipe = new MessageChannel();
  engine.postMessage({ pipe: pipe.port1 }, [pipe.port1]);
  node.port.postMessage({ pipe: pipe.port2 }, [pipe.port2]);
  const volume = new GainNode(context, { gain: options.silent ? 0 : 1 }); // tests run without a sound
  context.createMediaStreamSource(stream).connect(node).connect(volume).connect(context.destination);
  await context.resume();

  const stats = { info, beeps: [], heard: [], gap: [], late: 0, played: 0, work: [] };
  engine.onmessage = ({ data }) => { if (data.work) stats.work.push(data.work); if (data.error) stats.error = data.error; };
  node.port.onmessage = ({ data }) => {
    if (data.heard != null) {
      const { contextTime, performanceTime } = context.getOutputTimestamp();
      stats.heard.push(performance.timeOrigin + performanceTime + (data.heard - contextTime) * 1000);
      stats.gap.push((context.currentTime - contextTime) * 1000 - (performance.now() - performanceTime));
    }
    if (data.beep != null) {
      // When does this sample reach the loudspeaker?
      const { contextTime, performanceTime } = context.getOutputTimestamp();
      stats.beeps.push(performance.timeOrigin + performanceTime + (data.beep - contextTime) * 1000);
    }
    if (data.count) Object.assign(stats, data.count);
    if (data.recording) stats.resolve?.(data.recording);
  };
  session = { stats, node, context, stop() { stream.getTracks().forEach((t) => t.stop()); engine.terminate(); context.close(); } };
  globalThis.session = session;
  globalThis.takeRecording = () => new Promise((resolve) => { stats.resolve = resolve; node.port.postMessage({ give: true }); });
  return { delay, info, outputLatency: context.outputLatency };
}
