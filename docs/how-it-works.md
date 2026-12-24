# How it works

```
your video ──► read the sound ──► split into 11-second pieces ──► SCNet ──► keep the voices ──► blend the pieces
    │                                                                                                 │
    └────────────── picture, subtitles, chapters: copied as they are ──────────────► join ◄───────────┘
                                                                                      │
                                                                             check it, then save it
```

1. **Look inside** (`media.probe`). FFprobe reports what the file holds. No sound, damage, or an empty file stops here with a plain message.
2. **Read the sound** (`media.read_audio`). FFmpeg decodes the main track a little at a time. Gaps are filled and the start is lined up with the picture, so the new sound lands exactly where the old one was.
3. **Separate** (`overlap.clean_stream`, `separator.VoiceKeeper`). The sound goes through the model in 11-second pieces that share 2 seconds with their neighbours. The shared parts are blended, so no join can be heard. Only a few pieces are in memory at once, so a three-hour lecture needs no more memory than a short clip.
4. **Silence the leftovers** (`separator.LeftoverGate`). Now and then the model takes an instrument for a voice, which is easy to hear where nobody is speaking. A small speech detector finds those places. Because the detector can hear long, drawn-out recitation as "not speech", it is never trusted alone: a moment is only silenced if music or noise was really taken out there too.
5. **Join** (`media.join`). The picture is copied packet for packet, never compressed again. The original sound is never selected for the output, so it cannot end up there by accident.
6. **Check** (`pipeline._check_result`). The new file is opened again. It must have one sound track, the same kind of picture and the right length. Only then does it get its final name.

If any step fails, the work folder is deleted and you get the reason. There is no fallback that saves something else.

## The rule about failing

Version 1 looked for `vocals.mp3`, and if it was missing it used `no_vocals.mp3`, which is the music by itself. This version is built so that cannot happen:

- the model's output must be the right shape and contain real numbers, or the job fails
- the model files are checked against their fingerprints before use
- only the cleaned track is ever mapped into the result
- the final name appears only after the finished file has been checked

`tests/test_overlap.py` and `tests/test_pipeline.py` hold each of these in place.

## Privacy

- The app's page is served by the app itself on `127.0.0.1`, with a random port and a random key. Requests from other websites, other host names or without the key are refused.
- FFmpeg is only allowed to open local files (`-protocol_whitelist file,pipe`). A video that points at a web address is refused instead of fetched.
- The only part that uses the internet is the optional link import, which is not in the ready-made app.

## Choosing the model

Five models were measured on the same recordings. See [bench/](../bench/README.md) for the method.

<!-- MODEL TABLE -->

## Layout of the code

| File | Job |
| --- | --- |
| `separator.py` | The two models, and getting sound in and out of their formats |
| `overlap.py` | Running any separator over sound of any length |
| `media.py` | Everything that talks to FFmpeg |
| `pipeline.py` | One file from start to finish |
| `jobs.py` | The list of files and the worker |
| `server.py`, `ui/` | The app's page and the small local server behind it |
| `window.py`, `cli.py` | The desktop window and the command line |
| `links.py` | Optional link import |
