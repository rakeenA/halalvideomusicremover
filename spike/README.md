# The experiments

How the design was chosen, kept as it was. Nothing here is part of the extension. The scripts expect files that are not in the repository (models, clips, other tools), so they are here to be read more than to be run. The finished comparison is explained in [docs/testing.md](../docs/testing.md#how-the-results-were-measured).

## First live test (25 Dec 2026)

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
The second pass had not been run live at this point; the main README has the later live results.

Browser speed for a 2 s window, processor only: 1 thread 2.6 s, 2 threads 1.3 s, 4 threads 0.8 s, 6 threads 0.65 s.
Graphics do not help: the LSTMs alone take 3.0 s on Intel graphics (0.74 s on the RTX 3050).

## The finished comparison

`compare.py` with the extension's own last steps (`product.mjs`), against the full NoMusic, both stages. `table.py` prints it.

| Median (worst clip) | Music left, speech | Accuracy | Clarity | Music left, film | Clarity | Music alone |
| --- | --- | --- | --- | --- | --- | --- |
| NoMusic 3.1.1 | -22.7 (-16.3) | 7.4 (1.6) | 0.82 (0.63) | -26.9 (-17.3) | 0.53 (0.20) | -20.3 (-15.5) |
| Cleanest | -26.8 (-20.1) | 18.1 (7.9) | 0.92 (0.83) | -27.5 (-20.9) | 0.66 (0.43) | -42.8 (-21.2) |
| Quick | -21.1 (-16.0) | 13.4 (4.9) | 0.84 (0.69) | not scored | not scored | not scored |
| Quick, light model | -17.4 (-12.0) | 11.4 (5.0) | 0.75 (0.63) | not scored | not scored | not scored |

One clip recorded live in quick mode matched the same engine run on the captured sound to 37 dB, so what is heard live is what was scored.
The early timings (0.8 s a window, 29 dB match) and the YouTube run without the extension were read off the screen; no log was kept.

Files fetched for this, each from its maker's own page: `rnnoise.wasm` (112 KB, BSD) and `fastenhancer_s/t.wasm` (1.2 MB) from NoMusic's repository, for comparison only; `fastenhancer_t/b/s/m/l.onnx` (8 MB in all, MIT code, see THIRD_PARTY.md for the weights) from FastEnhancer's release `onnx-48khz-v1`. Only T and S are used.
