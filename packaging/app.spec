# pyinstaller packaging/app.spec    (run packaging/get_ffmpeg.py first)
from pathlib import Path

root = Path(SPECPATH).parent
package = root / "src" / "halal_music_remover"
if not (package / "bin" / "ffmpeg.exe").is_file():
    raise SystemExit("Run packaging/get_ffmpeg.py first.")

a = Analysis(
    [str(root / "packaging" / "app.py")],
    pathex=[str(root / "src")],
    datas=[
        (str(package / "ui"), "halal_music_remover/ui"),
        (str(package / "models"), "halal_music_remover/models"),
        (str(root / "LICENSE"), "."),
        (str(root / "THIRD_PARTY.md"), "."),
    ]
    # Copied as they are: FFmpeg stays a separate program that can be replaced.
    + [(str(f), "bin") for f in (package / "bin").iterdir()],
    # Fetching from links is left out of the ready-made app on purpose.
    excludes=["yt_dlp", "tkinter", "PIL", "scipy", "pytest", "sympy", "matplotlib"],
)
# PyInstaller also collects FFmpeg's libraries a second time, outside bin.
ffmpeg = {f.name for f in (package / "bin").iterdir()}
a.binaries = [entry for entry in a.binaries if entry[0] not in ffmpeg]
exe = EXE(
    PYZ(a.pure),
    a.scripts,
    exclude_binaries=True,
    name="Halal Music Remover",
    icon=str(root / "packaging" / "icon.ico"),
    console=False,
    upx=False,
)
COLLECT(exe, a.binaries, a.datas, name="Halal Music Remover", upx=False)
