"""Scores what the live test recorded against the separate voice and music.   python live_score.py <clip> <tag>

Chrome resamples the tab's sound and now and then slips by a few milliseconds, so the
references are first moved, piece by piece, to where their sound really was.
"""
import sys, json, numpy as np
from compare import scene, live, scnet, spleeter, R
from metrics import music_left, si_sdr
from pystoi import stoi
name, tag = sys.argv[1:3]; kind, clip = name.split("-", 1); clip = "/".join(clip.rsplit("-", 2))
facts = json.load(open(f"results/live/{name}-{tag}.json")); a, b = (np.fromfile(f"results/live/{name}-{tag}-{s}.f32", "<f4") for s in ("in", "out"))
if not np.isfinite(b).all(): sys.exit("NOT NUMBERS in the output")
mix, *parts = scene(clip, kind); g = min(1, .9 / np.abs(mix).max()); mix = mix * g; parts = [p * g for p in parts]
n = 1 << (len(a) + len(mix)).bit_length(); at = int(np.argmax(np.fft.irfft(np.fft.rfft(a, n) * np.conj(np.fft.rfft(mix, n)), n)[: len(a)]))
D = round(facts["delay"] * R); T = min(len(mix), len(b) - D - at); heard, y = a[at:at+T], b[at+D:at+D+T]
S, P, F = R // 4, 1200, 8; placed = [np.zeros(T, "f") for _ in range(4)]; slips = 0; before = None
def fine(v, start, shift):  # v read at start - shift, with a fraction of a sample
    i = np.arange(start, start + S) - shift; j = np.floor(i).astype(int); t = i - j; w = lambda k: v[np.clip(j + k, 0, len(v) - 1)]
    return sum(w(k) * np.sinc(t - k) * np.cos(np.pi * (t - k) / (2 * F)) ** 2 for k in range(1 - F, F + 1))
for start in range(0, T - S, S):
    piece = heard[start:start+S]; lo = max(0, start - P); c = np.correlate(mix[lo:start+S+P], piece, "valid")
    if np.dot(piece, piece) > 1e-4 and c.max() > 0:
        k = int(np.argmax(c)); e = 0
        if 0 < k < len(c) - 1: e = .5 * (c[k-1] - c[k+1]) / (c[k-1] - 2*c[k] + c[k+1])
        shift = start - (lo + k + e); slips += before is not None and abs(shift - before) > 40; before = shift
    for out, v in zip(placed, (mix, *parts)): out[start:start+S] = fine(v, start, before or 0)
mix, s, x, m = placed; others = [s] if kind == "speech" else [s, x]
same = ""
if "options" in facts:
    model = facts["model"].split(":"); run, W = spleeter() if model[0] == "spleeter" else scnet(model[1]); o = facts["options"]
    same = f" | live vs same engine offline {si_sdr(y, live(run, W, a, o['hop'], o['ahead'])[at:at+T]):.0f} dB"
print(f"{name} {tag}: {facts.get('mode', '')} capture vs original {si_sdr(heard, mix):.0f} dB, slips {slips}{same} | music left {music_left(y, others, m):.1f} dB, accuracy {si_sdr(y, s):.1f} dB, clarity {stoi(s, y, R, extended=True):.2f} | silent {np.mean(np.abs(y) == 0) * 100:.1f}% | late {facts['lateSeconds']} s, delay {facts['delay']:.2f} s, {facts.get('work', '')} {facts.get('speed', '')}")
