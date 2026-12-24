"""Live quality of each candidate on the same clips, next to NoMusic's main model.

python compare.py <methods,comma> <clips,comma> [scenes,comma]
Methods: scnet-<frames>/<hop>/<ahead>, spleeter/<hop>/<ahead>, fast-s, fast-t, untouched
"""
import sys, subprocess, pathlib, json, time, numpy as np, onnxruntime as ort
from scipy.signal import resample_poly
from pystoi import stoi
from metrics import music_left, si_sdr, energy, db
R = 44100; here = pathlib.Path(__file__).parent; root = here.parent / ".downloads"; made = here / "results/compare"; made.mkdir(parents=True, exist_ok=True)
def load(p, start=10, seconds=30):
    return np.frombuffer(subprocess.run(["ffmpeg","-v","error","-ss",str(start),"-t",str(seconds),"-i",str(p),"-ac","1","-ar",str(R),"-f","f32le","-"],capture_output=True,check=True).stdout,"<f4").copy()
def scene(clip, kind):
    """The mixed sound, the voice in it, everything else that isn't music, and the music."""
    d = root / clip; s, m, x = (load(d / f"{n}.flac") for n in ("speech", "music", "sfx"))
    if kind == "speech": m = m * np.sqrt(energy(s) / energy(m)) * 10 ** (-5 / 20); x = x * 0
    if kind == "music": s = s * 0; x = x * 0
    if kind == "voice": m = m * 0; x = x * 0
    return s + x + m, s, x, m
sessions = {}
def net(name):
    if name not in sessions:
        o = ort.SessionOptions(); o.intra_op_num_threads = 4; sessions[name] = ort.InferenceSession(str(here / "ext/vendor" / name), o, providers=["CPUExecutionProvider"])
    return sessions[name]
def stft(x, frames, taper): return np.stack([np.fft.rfft(x[..., f*1024:f*1024+4096] * taper) for f in range(frames)], -1)
def istft(S, taper):
    frames = S.shape[-1]; out = np.zeros((*S.shape[:-2], 4096 + 1024 * (frames - 1))); w = np.zeros(out.shape[-1])
    for f in range(frames): out[..., f*1024:f*1024+4096] += np.fft.irfft(S[..., f], 4096) * taper; w[f*1024:f*1024+4096] += taper ** 2
    return out / np.maximum(w, 1e-6)
def scnet(tag):
    frames = int(tag.rstrip("q")); n = 485100 if frames == 476 else 1024 * (frames - 1); inner = 1024 * (frames - 1); one = np.ones(4096); s = net(f"scnet-{tag}.onnx")
    def run(x):
        mean, spread = x.mean(), x.std() + 1e-8; y = np.pad((x - mean) / spread, (0, max(0, inner - n)))[:inner]
        S = stft(np.pad(y, 2048, mode="reflect"), frames, one) / 64
        o = s.run(None, {"mix_spec": np.stack([S.real, S.imag, S.real, S.imag])[None].astype("f")})[0][0]
        v = istft((o[0] + o[2] + 1j * (o[1] + o[3])) / 2 * 64, one)[2048:2048 + inner] * spread
        return np.pad(v, (0, max(0, n - inner)))[:n].astype("f")
    return run, n
def spleeter():
    taper = np.hanning(4097)[:4096]; n = 1024 * 511; v, a = net("spleeter-vocals.onnx"), net("spleeter-accompaniment.onnx")
    def run(x):
        S = stft(np.pad(x, 2048, mode="reflect"), 512, taper); mag = np.abs(S[:1024]).T[None, None].astype("f").repeat(2, 0)
        V, A = v.run(None, {"x": mag})[0][0, 0] ** 2, a.run(None, {"x": mag})[0][0, 0] ** 2
        mask = np.zeros(S.shape); mask[:1024] = (V / (V + A + 1e-10)).T
        return istft(S * mask, taper)[2048:2048 + n].astype("f")
    return run, n
def live(separate, W, mix, hop, ahead, fade=.1):
    H, A, X = int(hop*R), int(ahead*R), int(fade*R); out = np.zeros(len(mix) + H + X, "f")
    w = np.minimum(1, (np.arange(H+X)+.5)/X); w[-X:] = 1 - (np.arange(X)+.5)/X
    pad = np.concatenate([np.zeros(W, "f"), mix, np.zeros(H+A+X, "f")]); end = H+A+X
    while (at := end-A-H-X) < len(mix):
        p = separate(pad[end:end+W])[W-A-H-X:W-A] * w; k = min(len(p), len(out)-at); out[at:at+k] += p[:k]; end += H
    return out[:len(mix)]
def fast(mix, size):
    f, t = made / "in.f32", made / "out.f32"; resample_poly(mix, 160, 147).astype("<f4").tofile(f)
    subprocess.run(["node", str(here / "fast_enhancer.mjs"), str(root / f"live/fast/fastenhancer_{size}.wasm"), str(f), str(t)], check=True, capture_output=True)
    y = resample_poly(np.fromfile(t, "<f4"), 147, 160).astype("f"); return np.pad(y, (0, max(0, len(mix)-len(y))))[:len(mix)]
def line_up(y, x, most=4096):
    """Remove a constant delay, so a model isn't marked down for being a few milliseconds late."""
    n = 1 << (len(x)*2).bit_length(); c = np.fft.irfft(np.fft.rfft(y, n) * np.conj(np.fft.rfft(x, n)), n); k = int(np.argmax(c[:most])); return np.pad(y[k:], (0, k)), k
def method(name, mix):
    if name == "untouched": return mix
    if name.startswith("fast"): return fast(mix, name[-1])
    model, hop, ahead = name.split("/"); run, W = spleeter() if model == "spleeter" else scnet(model.split("-")[1]); return live(run, W, mix, float(hop), float(ahead))
if __name__ == "__main__":
    import full_speed; full_speed.full()
    log = here / "results/compare.jsonl"
    for name in sys.argv[1].split(","):
        for kind in (sys.argv[3] if len(sys.argv) > 3 else "speech,film,music").split(","):
            rows = []
            for clip in sys.argv[2].split(","):
                mix, s, x, m = scene(clip, kind); t = time.time(); y = method(name, mix); took = time.time() - t
                np.save(made / f"{kind}-{clip.replace('/', '-')}-{name.replace('/', '_')}.npy", y)
                if kind == "music": row = dict(left=db(energy(y) / energy(m)))
                else:
                    y, late = line_up(y, s if name != "untouched" else mix); others = [s] if kind == "speech" else [s, x]
                    row = dict(**({} if kind == "voice" else dict(left=music_left(y, others, m))), accuracy=si_sdr(y, s), clarity=float(stoi(s, y, R, extended=True)), late=late)
                rows.append(row); log.open("a").write(json.dumps(dict(method=name, scene=kind, clip=clip, took=round(took, 1), **row)) + "\n")
            print(f"{name:18} {kind:7}", *(f"{k} median {np.median([r[k] for r in rows]):.2f} worst {(max if k in ('left','late') else min)(r[k] for r in rows):.2f} |" for k in rows[0]), f"took {took:.0f}s", flush=True)
