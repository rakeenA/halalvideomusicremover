"""Before any browser work: what does living with little look-ahead cost in quality?

Same model, same clips and same scores as the file app, but each slice may only see
`ahead` seconds of what follows it, as it would live.
"""
import sys, subprocess, pathlib, json, numpy as np
sys.path.insert(0, "."); from metrics import music_left, si_sdr, energy, db
from pystoi import stoi
import onnxruntime as ort
R = 44100; root = pathlib.Path("../.downloads"); clips = [root/"dnr/eng"/f"{i:06d}" for i in map(int, sys.argv[2].split(","))]
def load(p, start=10, seconds=30): return np.frombuffer(subprocess.run(["ffmpeg","-v","error","-ss",str(start),"-t",str(seconds),"-i",str(p),"-ac","1","-ar",str(R),"-f","f32le","-"],capture_output=True,check=True).stdout,"<f4").copy()
src = open("separator_file_app.py", encoding="utf8").read().replace("from .errors import FriendlyError", "class FriendlyError(Exception): pass").replace('Path(__file__).parent / "models"', 'Path("../.downloads/models")')
ns = {"__name__": "sep", "__file__": __file__}; exec(compile(src, "sep", "exec"), ns)
model = ns["VoiceKeeper"](gate=False); W = model.segment
def live(mix, hop, ahead, fade=.1):
    H, A, X = int(hop*R), int(ahead*R), int(fade*R); out = np.zeros(len(mix)+H, "f"); w = np.minimum(1, (np.arange(H+X)+.5)/X); w[-X:] = 1-(np.arange(X)+.5)/X
    padded = np.concatenate([np.zeros(W, "f"), mix, np.zeros(H+A+X, "f")]); end = H+A+X
    while end - A - H - X < len(mix):
        o = model.keep(padded[None, end:end+W])[0]; piece = o[W-A-H-X:W-A]*w; at = end-A-H-X
        n = min(len(piece), len(out)-at); out[at:at+n] += piece[:n]; end += H
    return out[:len(mix)]
rows = {}
for clip in clips:
    s, m = load(clip/"speech.flac"), load(clip/"music.flac"); m = m*np.sqrt(energy(s)/energy(m))*10**(-5/20)
    for hop, ahead in json.loads(sys.argv[1]):
        o = live(s+m, hop, ahead); rows.setdefault(f"hop {hop} ahead {ahead}", []).append((music_left(o,[s],m), si_sdr(o,s), stoi(s,o,R,extended=True)))
        print(clip.name, hop, ahead, *(round(float(v),2) for v in rows[f"hop {hop} ahead {ahead}"][-1]), flush=True)
for k, v in rows.items(): print("==", k, "music left %.1f dB, speech accuracy %.1f dB, clarity %.3f" % tuple(np.median(v, axis=0)))
