// Runs inside pages of sites where the viewer asked for "no wait", before anything else does.
// Streaming players get their sound in small pieces, well ahead of time. This listens in on those
// pieces, so they can be cleaned before they are due. It changes nothing about how the page works,
// keeps them in memory only, and hands them to nobody but this extension.
(() => {
  if (window[Symbol.for("music-remover")]) return;
  window[Symbol.for("music-remover")] = true;
  const MOST = 24e6; // bytes to remember, about 25 minutes of sound
  const sources = new WeakMap(), addresses = new Map(), streams = new WeakMap();
  let log = [], size = 0, listener = null, count = 0;
  const number = (source) => sources.get(source) ?? (sources.set(source, ++count), count);
  const tell = (entry) => {
    log.push(entry);
    size += entry.bytes?.length ?? 0;
    while (size > MOST) size -= log.shift().bytes?.length ?? 0;
    listener?.postMessage(entry);
  };
  const around = (owner, name, act) => {
    const original = owner?.prototype?.[name];
    if (!original) return;
    owner.prototype[name] = { [name](...values) { return act(() => original.apply(this, values), this, values); } }[name];
  };
  for (const kind of [window.MediaSource, window.ManagedMediaSource]) {
    around(kind, "addSourceBuffer", (go, source, [type]) => {
      const buffer = go();
      if (/^audio\//i.test(type)) streams.set(buffer, { source: number(source), stream: ++count, type });
      return buffer;
    });
  }
  around(window.SourceBuffer, "changeType", (go, buffer, [type]) => {
    const result = go(), stream = streams.get(buffer);
    if (stream) Object.assign(stream, { type, stream: ++count });
    return result;
  });
  around(window.SourceBuffer, "appendBuffer", (go, buffer, [data]) => {
    const stream = streams.get(buffer);
    if (!stream) return go();
    const offset = buffer.timestampOffset;
    const bytes = (ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)).slice();
    const result = go(); // if the page made a mistake, this throws, and nothing is noted
    tell({ ...stream, offset, bytes });
    return result;
  });
  around(window.SourceBuffer, "abort", (go, buffer) => {
    const result = go(), stream = streams.get(buffer);
    if (stream) tell({ ...stream, reset: true });
    return result;
  });
  const address = URL.createObjectURL;
  URL.createObjectURL = function createObjectURL(thing) {
    const url = address.call(URL, thing);
    if (window.MediaSource && thing instanceof MediaSource) {
      addresses.set(url, number(thing));
      listener?.postMessage({ address: url, source: number(thing) });
    }
    return url;
  };
  addEventListener("message", (event) => {
    if (event.source !== window || event.data !== "music-remover: listen" || !event.ports[0]) return;
    event.stopImmediatePropagation();
    listener = event.ports[0];
    listener.postMessage({ here: true });
    for (const [url, source] of addresses) listener.postMessage({ address: url, source });
    for (const entry of log) listener.postMessage(entry);
    listener.onmessage = ({ data }) => { if (data === "stop") listener = null; };
  }, true);
})();
