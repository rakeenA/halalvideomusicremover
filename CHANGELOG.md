# Changelog

## 2.0.0 (unreleased)

A complete rebuild. Nothing from version 1 is left except the idea.

**New**

- Clean videos and sound files you already have: choose them, drop them in, or give a whole folder.
- Compare before and after inside the app, with a picture of what was taken out.
- Works offline. The model is included, so there is nothing to download on first use.
- The picture is copied exactly, never compressed again. Subtitles and chapters are kept where the format allows.
- Names in Arabic, Bangla and other scripts work.
- A command line for doing many files at once.
- A ready-made Windows app that needs neither Python nor FFmpeg.

**Fixed**

- If the voice cannot be separated, you now get a clear message and no file. Version 1 could hand you the *music-only* track instead.
- Link import now takes the best picture up to 1080p. Version 1 could settle for 360p, or find nothing.
- A failed or stopped job leaves no half-finished files behind, and nothing is ever overwritten.

**Changed**

- The code is now under GPL-3.0-or-later. Version 1 used a Creative Commons licence, which is not meant for software.
- The separation model is SCNet (MIT) instead of Demucs.
- Link import is optional and off in the ready-made app. It asks you to confirm that you may download the video, and it never uses logins or cookies.
- FFmpeg is no longer stored in the repository.
