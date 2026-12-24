"""Use the packaged app the way a person's computer would, without its window.

python packaging/check_app.py "dist/Halal Music Remover"
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def main() -> None:
    folder = Path(sys.argv[1]).absolute()
    inside = folder / "_internal"
    for needed in ("bin/ffmpeg.exe", "bin/ffprobe.exe", "bin/FFMPEG-LICENSE.txt", "LICENSE", "THIRD_PARTY.md",
                   "halal_music_remover/ui/index.html", "halal_music_remover/models/scnet.int8.onnx",
                   "halal_music_remover/models/silero_vad_v6.onnx"):  # fmt: skip
        assert (inside / needed).is_file(), f"{needed} is missing from the app"

    with tempfile.TemporaryDirectory() as work:
        source = Path(work, "ভিডিও مقطع.mp4")
        subprocess.run(
            [inside / "bin" / "ffmpeg.exe", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:d=6",
             "-f", "lavfi", "-t", "6", "-i", "sine=f=440", "-c:v", "mpeg4", str(source)],
            check=True,
        )  # fmt: skip
        # Nothing else on PATH: the app has to work on a computer without Python or FFmpeg.
        bare = {
            k: v for k, v in os.environ.items() if k.upper() in ("SYSTEMROOT", "TEMP", "TMP", "USERPROFILE")
        }
        app = folder / "Halal Music Remover.exe"
        done = subprocess.run([app, "--clean", str(source)], env=bare, timeout=300)
        assert done.returncode == 0, f"the app stopped with code {done.returncode}"
        output = source.with_name(f"{source.stem} - no music.mp4")
        probe = subprocess.run(
            [inside / "bin" / "ffprobe.exe", "-v", "error", "-show_streams", "-of", "json", str(output)],
            check=True, capture_output=True,
        )  # fmt: skip
        kinds = [stream["codec_type"] for stream in json.loads(probe.stdout)["streams"]]
        assert kinds == ["video", "audio"], kinds
    size = sum(f.stat().st_size for f in folder.rglob("*") if f.is_file()) / 1e6
    print(f"The packaged app works. It takes {size:.0f} MB.")


if __name__ == "__main__":
    main()
