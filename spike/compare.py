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
    d = root / clip; kept = made / f"clip-{clip.replace('/', '-')}.npy"
    if not kept.exists(): np.save(kept, np.stack([load(d / f"{n}.flac") for n in ("speech", "music", "sfx")]))
    s, m, x = np.load(kept)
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
    f, t = made / "in.f32", made / "out.f32"; size, full = size.rstrip("+"), size.endswith("+"); resample_poly(mix, 160, 147).astype("<f4").tofile(f)
    subprocess.run(["node", str(here / "fast_enhancer.mjs"), str(root / f"live/fast/fastenhancer_{size}.wasm"), str(f), str(t)], check=True, capture_output=True)
    if full: subprocess.run(["node", str(here / "rnnoise.mjs"), str(t), str(t)], check=True, capture_output=True)
    y = resample_poly(np.fromfile(t, "<f4"), 147, 160).astype("f"); return np.pad(y, (0, max(0, len(mix)-len(y))))[:len(mix)]
def enhance(mix, size):
    """FastEnhancer from its authors' own files, one hop after another as it would run live."""
    key = "fe" + size; as_is = size.endswith("44"); size = size.removesuffix("44")  # "44": sound at 44.1 kHz fed as if it were 48
    if key not in sessions:
        o = ort.SessionOptions(); o.intra_op_num_threads = 1; sessions[key] = ort.InferenceSession(str(root / f"live/fast/fastenhancer_{size}.onnx"), o, providers=["CPUExecutionProvider"])
    s = sessions[key]; hop = s.get_inputs()[0].shape[1]; feed = {i.name: np.zeros(i.shape, "f") for i in s.get_inputs()[1:]}; late = 1024 - hop
    x = mix if as_is else resample_poly(mix, 160, 147).astype("f"); x = np.pad(x, (0, late + hop - (len(x) + late) % hop)); out = []; began = time.time()
    for at in range(0, len(x), hop):
        got = s.run(None, {"wav_in": x[None, at:at+hop], **feed}); out.append(got[0][0]); feed = {k: v for k, v in zip(feed, got[1:])}
    enhance.speed = (time.time() - began) / (len(x) / 48000)
    y = np.concatenate(out)[late:]; y = (y if as_is else resample_poly(y, 147, 160)).astype("f"); return np.pad(y, (0, max(0, len(mix) - len(y))))[:len(mix)]
def turn_down(before, after, most):
    """Take over only what the second model turns down, and never by more than `most` dB."""
    from scipy.signal import stft as S, istft as I
    f = dict(fs=R, nperseg=2048, noverlap=1536); B, A = S(before, **f)[2], S(after, **f)[2]
    return I(B * np.clip(np.abs(A) / (np.abs(B) + 1e-9), 10 ** (-most / 20), 1), **f)[1][:len(before)].astype("f")
def line_up(y, x, most=4096):
    """Remove a constant delay, so a model isn't marked down for being a few milliseconds late."""
    n = 1 << (len(x)*2).bit_length(); c = np.fft.irfft(np.fft.rfft(y, n) * np.conj(np.fft.rfft(x, n)), n); k = int(np.argmax(c[:most])); return np.pad(y[k:], (0, k)), k
def method(name, mix, saved=None):
    if name.startswith("ours"):  # the extension's own code: ours-clean, ours-quick, ours-light
        f, t, v = made / "p-in.f32", made / "p-out.f32", made / "p-voices.f32"; mix.astype("<f4").tofile(f); more = ["light"] if name == "ours-light" else []
        if name == "ours-clean": np.load(saved("scnet-88q/1/0.3")).astype("<f4").tofile(v); more = [str(v)]
        subprocess.run(["node", str(here / "product.mjs"), "clean" if name == "ours-clean" else "quick", str(f), str(t), *more], check=True, capture_output=True)
        return np.fromfile(t, "<f4")
    if name == "nomusic": return fast(mix, "s+")
    if name.startswith("fe-"): return enhance(mix, name[3:])
    if ">" in name:
        first, size, most = name.split(">"); y = np.load(saved(first)); return turn_down(y, enhance(y, size), float(most))
    if name == "untouched": return mix
    if name.startswith("fast"): return fast(mix, name[-1])
    model, hop, ahead = name.split("/"); run, W = spleeter() if model == "spleeter" else scnet(model.split("-")[1]); return live(run, W, mix, float(hop), float(ahead))
if __name__ == "__main__":
    import full_speed; full_speed.full()
    log = here / "results/scores.jsonl"; rows = {}
    if log.exists(): rows = {(r["method"], r["scene"], r["clip"]): r for r in map(json.loads, log.open())}
    kinds = (sys.argv[3] if len(sys.argv) > 3 else "speech,film,voice,music").split(","); stop = time.time() + float(sys.argv[4] if len(sys.argv) > 4 else 480)
    for name in sys.argv[1].split(","):
        for kind in kinds:
            for clip in sys.argv[2].split(","):
                if (name, kind, clip) in rows: continue
                if time.time() > stop: sys.exit(75)  # someone else's turn; run again to carry on
                place = lambda n: made / f"{kind}-{clip.replace('/', '-')}-{n.replace('/', '_').replace('>', '~')}.npy"
                mix, s, x, m = scene(clip, kind); t = time.time()
                y = np.load(place(name)) if place(name).exists() else method(name, mix, place); took = time.time() - t; np.save(place(name), y)
                if kind == "music": row = dict(left=db(energy(y) / energy(m)))
                else:
                    y, late = line_up(y, s if name != "untouched" else mix); others = [s] if kind == "speech" else [s, x]
                    row = dict(**({} if kind == "voice" else dict(left=music_left(y, others, m))), accuracy=si_sdr(y, s), clarity=float(stoi(s, y, R, extended=True)), late=late)
                row = dict(method=name, scene=kind, clip=clip, took=round(took, 1), **row); log.open("a").write(json.dumps(row) + "\n")
