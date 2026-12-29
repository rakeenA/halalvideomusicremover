> [!NOTE]
> **This rewrite for video files was never released,** so there is no download of it: run it with Python, as below.
> The project is now **[Live Music Remover](https://github.com/rakeenA/halalvideomusicremover)**, a Chrome extension that takes the music out while the video plays.

# Halal Music Remover

**Take the music out of a video and keep the voices. Free, offline and private.**

![The app after cleaning a lecture. A bar chart of the sound shows the voice that was kept and the music that was taken out, with a Before and After switch.](docs/images/after.png)

Drop in a video, and get back a copy with the voices clear and the music taken out. The picture is copied exactly as it was. Nothing is uploaded: everything happens on your own computer.

- **Any video you have.** MP4, MOV, MKV, WebM, AVI, WMV and more, and sound files too.
- **Hear the difference.** Switch between before and after while it plays.
- **A whole folder at once.** Add it and walk away.
- **Nothing to set up or choose.** The model is included, and it works without internet or a special graphics card.
- **It never pretends.** If a video cannot be cleaned, you are told why and no file is saved. Your original is never changed.

## Install

### Windows, ready-made

1. Download **Halal-Music-Remover-Windows.zip** from the [latest release](https://github.com/rakeenA/halalvideomusicremover/releases/latest).
2. Right-click it and choose **Extract All**.
3. Open the new folder and double-click **Halal Music Remover**.

Windows may say it does not know the app, because it is not signed (a certificate costs money every year). If you downloaded it from this page, choose **More info**, then **Run anyway**.

### Windows, Mac or Linux, with Python

You need [Python](https://www.python.org/downloads/) 3.11 or newer and FFmpeg:

| | Install FFmpeg |
| --- | --- |
| Windows | `winget install Gyan.FFmpeg` |
| Mac | `brew install ffmpeg` |
| Debian, Ubuntu | `sudo apt install ffmpeg` |

Open a new terminal, then:

```
pip install https://github.com/rakeenA/halalvideomusicremover/archive/refs/heads/rebuild-v2.zip
halal-music-remover
```

On Linux the app opens in your web browser. It is still only on your computer.

## Use

Choose videos, choose a folder, or drop them into the window. Each finished copy is saved next to its original as `name - no music.mp4`. **Compare** plays it with a before and after switch.

From a terminal:

```
halal-music-remover lecture.mp4
halal-music-remover "D:\Lectures" -o "D:\Lectures without music"
```

<details>
<summary>Optional: fetch a video from a link</summary>

This is for videos you made, or have the right to download. It is not in the ready-made app. With Python:

```
pip install yt-dlp
```

**Add from a link** then appears in the app. It takes the best picture up to 1080p. It has no way to sign in, and refuses private and copy-protected videos.

</details>

## How well it works

*Final measurements are being completed.*
<!-- RESULTS -->

## Known limits

- **Only voices are kept.** Footsteps, rain, applause and other sounds go too. Keeping them was tried, and every method let too much music back in.
- **Singing is a voice.** A song keeps its singer and loses its instruments. If someone sings behind the speaker, that singing stays.
- **Some music can remain**, mostly instruments that sound like a voice. Listen with **Compare** before you share a video.
- **Speech can sound a little thinner** where the music was loud, and very quiet words under loud music can be lost.
- **Surround sound becomes stereo**, and if a file has several sound tracks, only the main one is cleaned and kept.
- **Subtitles** inside a file are kept in MKV, MP4 and MOV, and in WebM when they are WebVTT. Otherwise the app tells you they were left out.
- **The Windows app is not signed**, so Windows warns about it the first time. Mac and Linux need the Python install.

## Privacy

There is no account, no upload and no tracking. The app makes no internet connection at all, apart from the optional link import when you use it. [How it works](docs/how-it-works.md#privacy) explains how that is enforced.

## Working on it

```
git clone https://github.com/rakeenA/halalvideomusicremover
cd halalvideomusicremover
pip install -e ".[dev]"
pytest
```

[How it works](docs/how-it-works.md) is the place to start. [bench/](bench/README.md) explains how to measure a change to the sound. The Windows app is built with `python packaging/get_ffmpeg.py` and then `pyinstaller packaging/app.spec`.

Found a problem? [Open an issue](https://github.com/rakeenA/halalvideomusicremover/issues) and say what kind of video it was. The message under **Technical details** helps.

## Credits and licence

By [rakeenA](https://github.com/rakeenA), a student in Bangladesh. Built with [Claude](https://claude.com/claude-code): version 2's code, tests and documentation were written by Claude under his direction.

The voices are found by [SCNet](https://github.com/starrytong/SCNet), and [FFmpeg](https://ffmpeg.org) handles the video files. [THIRD_PARTY.md](THIRD_PARTY.md) lists everything used and its licence.

The code is under the [GNU General Public License, version 3 or later](LICENSE): use it, change it and share it freely, and share your changes under the same terms.
