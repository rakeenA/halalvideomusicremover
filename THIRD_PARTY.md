# Whose work this is

Halal Music Remover. Copyright (C) 2026 [rakeenA](https://github.com/rakeenA). Our own code is under GPL-3.0; the full text is in `LICENSE`. The source is at [rakeenA/halalvideomusicremover, branch live-extension](https://github.com/rakeenA/halalvideomusicremover/tree/live-extension).

The parts below are other people's work and keep their own licences.

| Part | Made by | Licence | Where from |
| --- | --- | --- | --- |
| SCNet, the voice model (`models/voices.onnx`) | Weinan Tong and others; weights published by starrytong and Roman Solovyev (ZFTurbo) | MIT | [starrytong/SCNet](https://github.com/starrytong/SCNet), [checkpoint v1.0.6](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v.1.0.6) |
| FastEnhancer S, the speech model (`models/speech.onnx`) | AHN Sung Hwan | MIT for the code; see below for the weights | [aask1357/fastenhancer](https://github.com/aask1357/fastenhancer), release `onnx-48khz-v1` |
| FastEnhancer T, the light speech model (`models/speech-light.onnx`) | the same | the same | the same |
| Silero VAD v6, the voice detector (`models/voice-or-not.onnx`) | Silero Team | MIT | [snakers4/silero-vad](https://github.com/snakers4/silero-vad) |
| ONNX Runtime Web 1.31.1 (`vendor/`) | Microsoft | MIT, and those of the parts inside it | [npm](https://www.npmjs.com/package/onnxruntime-web/v/1.31.1) |

**Inside ONNX Runtime** are parts by others, such as Eigen, protobuf, Abseil and FlatBuffers. Their notices, as Microsoft publishes them with version 1.31.1, are in `licences/ONNX-Runtime-ThirdPartyNotices.txt` in the extension's folder.

**What was changed.** SCNet was exported again for a two-second window, with only its voice output, and its LSTM and matrix weights stored in 8 bits (`spike/export_scnet.py` and `spike/quantize.py` in the source). The others are unchanged.

**About the weights.** Code licences don't always settle what applies to trained weights:
- The author of SCNet [confirms](https://github.com/starrytong/SCNet/issues/35#issuecomment-4999873539) that its weights are MIT. They were trained on MUSDB18-HQ, a data set licensed for educational use.
- The author of FastEnhancer says they would like the weights to be MIT too, but that some training data was for non-commercial use, so anyone using them commercially does so at their own risk. This extension is free and sells nothing. **Do not put it in a paid product without looking into this first.**

The full MIT licence texts:

Copyright (c) 2024 starrytong (SCNet)

Copyright (c) 2024 Roman Solovyev (ZFTurbo)

Copyright (c) 2025 AHN Sung Hwan (FastEnhancer)

Copyright (c) 2020-present Silero Team (Silero VAD)

Copyright (c) Microsoft Corporation (ONNX Runtime)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
