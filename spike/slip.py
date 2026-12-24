"""Does captured sound keep a steady place in time?   python slip.py <recording name> ..."""
import sys, numpy as np
from compare import scene, R
for full in sys.argv[1:]:
    name = full.rsplit("-", 1)[0]; kind, clip = name.split("-", 1); clip = "/".join(clip.rsplit("-", 2)); mix = scene(clip, kind)[0]; mix = mix * min(1, .9 / np.abs(mix).max()); a = np.fromfile(f"results/live/{full}-in.f32", "<f4")
    n = 1 << (len(a) + len(mix)).bit_length(); at = int(np.argmax(np.fft.irfft(np.fft.rfft(a, n) * np.conj(np.fft.rfft(mix, n)), n)[: len(a)])); L = R // 2; row = []
    for t in range(0, len(mix) - L, R):
        r, w = mix[t:t+L], a[max(0, at+t-2000):at+t+L+2000]
        c = np.correlate(w, r, "valid") if len(w) >= L else np.zeros(1); k = int(np.argmax(c)); q = w[k:k+L]; row.append(f"{k-2000}/{np.dot(q, r)/np.sqrt(np.dot(q, q)*np.dot(r, r)+1e-12):.3f}")
    print(full, "start", round(at / R, 3), "| shift in samples / match, each second:", " ".join(row))
