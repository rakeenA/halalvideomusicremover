# What this project is built on

This project's own code is under the [GNU General Public License, version 3 or later](LICENSE). It relies on the work of others:

| What | Used for | Licence | Shipped with the Windows app |
| --- | --- | --- | --- |
| [SCNet](https://github.com/starrytong/SCNet) by Weinan Tong and others, converted to ONNX by [audiojs](https://huggingface.co/audiojs/scnet) | The model that tells voices from music | [MIT](src/halal_music_remover/models/LICENSE-SCNet.txt) | Yes, and in this repository (13 MB) |
| [Silero VAD](https://github.com/snakers4/silero-vad) by the Silero Team, as packaged in [faster-whisper](https://github.com/SYSTRAN/faster-whisper) | The small model that notices when nobody is speaking | [MIT](src/halal_music_remover/models/LICENSE-Silero-VAD.txt) | Yes, and in this repository (1.2 MB) |
| [FFmpeg](https://ffmpeg.org), [LGPL build by BtbN](https://github.com/BtbN/FFmpeg-Builds) | Reading and writing video files | LGPL 3 | Yes, unchanged, as a separate program |
| [ONNX Runtime](https://onnxruntime.ai) by Microsoft | Running the model | MIT | Yes |
| [NumPy](https://numpy.org) | Working with sound | BSD 3-Clause | Yes |
| [pywebview](https://pywebview.flowrl.com) | The app window | BSD 3-Clause | Yes |
| [Python](https://www.python.org) | Running all of it | PSF | Yes |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Optional link import | Unlicense | No |

## About the model files

- File: `src/halal_music_remover/models/scnet.int8.onnx`, from [audiojs/scnet](https://huggingface.co/audiojs/scnet) at revision `e71bcdb42bce1d62b7fae25ba90fcbcf90f73f46`, SHA-256 `98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845`. The app checks both files against their fingerprints each time it starts work.
- File: `src/halal_music_remover/models/silero_vad_v6.onnx`, from faster-whisper 1.2.1, SHA-256 `4cbf549b8326f60f80f2536d9eefeb450a9abe83365a098031c89719f1be17d2`.
- The author of SCNet has [confirmed in writing](https://github.com/starrytong/SCNet/issues/35#issuecomment-4999873539) that the trained weights are MIT, and that converted versions may be passed on. MIT allows commercial use.
- One open point, so you can judge for yourself: SCNet was trained on MUSDB18-HQ, a music collection licensed for educational use. Whether a training collection's terms reach the finished model is not settled. If you plan to build a business on it, get advice first.

FFmpeg's source code is available from [ffmpeg.org](https://ffmpeg.org/download.html) and the exact build recipe from the BtbN page above. To use another FFmpeg, replace the files in the app's `_internal\bin` folder.

The test recordings used in `bench/` are not included. [Divide and Remaster v3](https://zenodo.org/records/12702476) and the recitations from Wikimedia Commons are under CC BY-SA 4.0.
