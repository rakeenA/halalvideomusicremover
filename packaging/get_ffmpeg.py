"""Fetch the FFmpeg that is shipped inside the Windows app, and check it is the right one.

An LGPL build is used on purpose: it can be shipped beside this app, and it holds
everything needed, because the picture is copied and never compressed again.
"""

from __future__ import annotations

import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

URL = (
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/"
    "ffmpeg-n9.1-7-gb19b76de55-win64-lgpl-shared-9.1.zip"
)
SHA256 = "6a8af335105d39a89a4314b03d913e5e2d37a54301ba3c88e9d4a02b04fdced7"
TARGET = Path(__file__).parent.parent / "src" / "halal_music_remover" / "bin"


def main() -> None:
    with urllib.request.urlopen(URL) as reply:
        data = reply.read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise SystemExit("The FFmpeg download does not match its checksum. Nothing was kept.")
    TARGET.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for member in (name for name in archive.namelist() if not name.endswith("/")):
            name = PurePosixPath(member).name
            wanted = (member.count("/") == 2 and "/bin/" in member and name != "ffplay.exe") or (
                name == "LICENSE.txt"
            )
            if name and wanted:
                (TARGET / ("FFMPEG-" + name if name == "LICENSE.txt" else name)).write_bytes(
                    archive.read(member)
                )
    print("FFmpeg is in", TARGET)


if __name__ == "__main__":
    main()
