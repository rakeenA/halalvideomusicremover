"""Ours followed by a light speech cleaner: does it take out what our model leaves without hurting the voice?"""
import json, sys, numpy as np
import compare as c
from scipy.signal import stft, istft
import full_speed; full_speed.full()
clips = [f"dnr/eng/{i:06d}" for i in range(8)] + [f"dnr/inc/{i:06d}" for i in range(6)]
def soften(before, after, floor_db):  # only turn down, never by more than the floor
    f = dict(fs=c.R, nperseg=2048, noverlap=1536); B, A = stft(before, **f)[2], stft(after, **f)[2]
    g = np.clip(np.abs(A) / (np.abs(B) + 1e-9), 10 ** (floor_db / 20), 1); return istft(B * g, **f)[1][: len(before)].astype("f")
table = {}
for kind in ("speech", "film", "voice", "music"):
    for clip in clips:
        ours = np.load(c.made / f"{kind}-{clip.replace('/', '-')}-scnet-88q_1_0.3.npy"); mix, s, x, m = c.scene(clip, kind); chain = c.fast(ours, "s"); chain = np.pad(chain[470:], (0, 470))
        for name, y in (("ours", ours), ("ours>fast", chain), ("ours>fast -12", soften(ours, chain, -12)), ("ours>fast -20", soften(ours, chain, -20))):
            if kind == "music": r = (c.db(c.energy(y) / c.energy(m)),)
            else: r = (0 if kind == "voice" else c.music_left(y, [s] if kind == "speech" else [s, x], m), c.si_sdr(y, s), float(c.stoi(s, y, c.R, extended=True)))
            table.setdefault((kind, name), []).append(r)
    for (k, n), r in table.items():
        if k == kind: r = np.array(r); print(f"{k:7}{n:15}", "music left median %.1f worst %.1f" % (np.median(r[:, 0]), r[:, 0].max()), "" if kind == "music" else "| accuracy %.1f worst %.1f | clarity %.3f worst %.3f" % (np.median(r[:, 1]), r[:, 1].min(), np.median(r[:, 2]), r[:, 2].min()), flush=True)
