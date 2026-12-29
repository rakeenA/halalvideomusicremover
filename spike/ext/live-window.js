// Turns a separator that needs a long stretch of sound into one that runs live.
//
// Every `hop` seconds the newest `window` seconds are separated again, and only a slice
// near the end is used: late enough to be recent, with `ahead` seconds of sound after it
// so the model has heard what comes next. Slices are cross-faded over `fade` seconds.
export function live({ separate, rate, window, hop, ahead, fade, allowance, info }) {
  const W = Math.round(window * rate), H = Math.round(hop * rate), A = Math.round(ahead * rate), X = Math.round(fade * rate);
  const D = Math.round((hop + ahead + fade + allowance) * rate);
  const ring = [new Float32Array(W * 2), new Float32Array(W * 2)];
  let captured = 0, end = H + A + X, tail = null, busy = false, usual = 0; // usual: samples that go by while one slice is worked out
  const slice = (stop) => ring.map((channel) => {
    const out = new Float32Array(W);
    for (let i = Math.max(0, W - stop); i < W; i++) out[i] = channel[(stop - W + i) % (W * 2)];
    return out;
  });
  return {
    delay: hop + ahead + fade + allowance, info,
    async push({ start, left, right }) {
      for (let i = 0; i < left.length; i++) {
        ring[0][(start + i) % (W * 2)] = left[i];
        ring[1][(start + i) % (W * 2)] = right[i];
      }
      captured = start + left.length;
      if (busy) return;
      busy = true;
      try {
        while (captured >= end) {
          const began = performance.now();
          // Would it arrive after its turn to be played? Then leave it silent and start on one that can make it.
          const skip = captured + usual > end - A - H - X + D;
          const from = end - A - H - X;
          let out;
          if (skip) { out = [new Float32Array(H + X), new Float32Array(H + X)]; }
          else {
            const voices = await separate(slice(end));
            usual = Math.max(usual * 0.8, ((performance.now() - began) / 1000) * rate);
            out = voices.map((channel) => channel.slice(W - A - H - X, W - A));
          }
          const ready = out.map((channel, c) => {
            const send = channel.slice(0, H);
            for (let i = 0; i < X; i++) {
              const g = (i + 0.5) / X;
              send[i] = send[i] * g + (tail ? tail[c][i] * (1 - g) : 0);
            }
            return send;
          });
          tail = out.map((channel) => channel.slice(H));
          if (skip) usual *= 0.8; // keep trying: the computer may be free again
          this.send(from, ready[0], ready[1]);
          postMessage({ work: { ms: Math.round(performance.now() - began), skip, behind: (captured - end) / rate } });
          end += H;
        }
      } finally { busy = false; }
    },
  };
}
