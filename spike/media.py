"""Test pages' sound: thirty-second mixes as WAV files that stay on this PC."""
import sys, pathlib, numpy as np
from scipy.io import wavfile
from compare import scene, R
out = pathlib.Path("results/media"); out.mkdir(parents=True, exist_ok=True)
for clip in sys.argv[1].split(","):
    for kind in ("speech", "film"):
        mix = scene(clip, kind)[0]; g = min(1, 0.9 / np.abs(mix).max())
        wavfile.write(out / f"{kind}-{clip.replace('/', '-')}.wav", R, (np.concatenate([np.zeros(R), mix * g, np.zeros(R * 8)])[:, None].repeat(2, 1) * 32767).astype("<i2"))
