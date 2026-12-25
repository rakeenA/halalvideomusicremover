# First live test (25 Dec 2026)

Fourteen 30-second clips, English and Indo-Aryan speech, mixed with music. Medians, worst clip in brackets.
Two pairs of clip sets share the same music, so this is fewer than fourteen different pieces of music.

| Speech over music | Music left (dB, lower is better) | Accuracy (dB) | Clarity (0 to 1) |
| --- | --- | --- | --- |
| Untouched | 0 | 5.0 | 0.74 |
| NoMusic's main model (FastEnhancer, without its RNNoise step) | -20.8 (-14.4) | 12.5 (2.6) | 0.83 (0.64) |
| Spleeter, 2 s steps | -15.5 (-8.3) | 13.2 (7.9) | 0.86 (0.72) |
| SCNet, 2 s window, 1 s steps | -20.5 (-10.5) | 16.0 (12.4) | 0.92 (0.83) |
| SCNet, then FastEnhancer turning down by at most 20 dB | -25.7 (-20.9) | 17.0 (7.4) | 0.92 (0.83) |

| Speech, music and effects | Music left | Accuracy | Clarity |
| --- | --- | --- | --- |
| NoMusic's main model | -22.9 (-16.0) | 5.3 (-5.0) | 0.54 (0.21) |
| SCNet | -20.8 (-10.3) | 1.6 (-2.8) | 0.65 (0.44) |
| SCNet, then FastEnhancer | -27.6 (-20.4) | 8.9 (-1.2) | 0.66 (0.43) |

These are offline runs of the live method. One clip was recorded live in Chrome and matched its offline run (29 dB).
The second pass has not been run live yet.

Browser speed for a 2 s window, processor only: 1 thread 2.6 s, 2 threads 1.3 s, 4 threads 0.8 s, 6 threads 0.65 s.
Graphics do not help: the LSTMs alone take 3.0 s on Intel graphics (0.74 s on the RTX 3050).
