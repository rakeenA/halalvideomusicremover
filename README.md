<img src="extension/icons/128.png" width="72" alt="">

# Live Music Remover

**A Chrome extension that takes the music out of the tab you are watching and leaves the voices.**

One click while a video plays. The sound is cleaned live, on your own computer, by models that ship inside the extension. No account, no upload, no server.

![A video of the Moon plays in Chrome. Below it, the sound that is heard: pink is the music, yellow is the narrator. After one click the pink disappears and the yellow stays.](docs/images/demo.webp)

*Version 3.0.3 in Chrome, cleanest mode. Pink is music and yellow is the narrator, measured from the sound that went in and came out: 0.6% of the music's energy was left. It was ready 5.6 seconds after the click; that wait is cut short here. The clip is silent.*

[Install](#install) · [Results](#results) · [How it works](#how-it-works) · [What it can't do](#what-it-cant-do) · [Privacy](#privacy) · [Development](#development)

## Install

You need Chrome 116 or newer on a computer. It isn't in the Chrome Web Store yet.

1. Download **[live-music-remover-3.0.3.zip](https://github.com/rakeenA/halalvideomusicremover/releases/download/v3.0.3/live-music-remover-3.0.3.zip)** and unzip it somewhere it can stay.
2. Open `chrome://extensions`, switch on **Developer mode** (top right), click **Load unpacked** and pick the `live-music-remover` folder.
3. A page opens that says what the extension uses. Press **I agree, turn it on**, then pin the yellow icon from the puzzle-piece menu.

Play a video and click the icon, or press **Alt+Shift+M**. Do the same again to turn it off. It is silent for a few seconds while it gets ready; then a small sign on the video says **Music removed**.

Edge, Brave and other Chromium browsers should work too, but haven't been tried. The [release page](https://github.com/rakeenA/halalvideomusicremover/releases/tag/v3.0.3) has the zip's SHA-256 checksum.

## Results

Compared with [NoMusic](https://github.com/mohamedsadiqaguenaou/NoMusic) 3.1.1, a good free extension that does the same job with small models only. Fourteen 30-second clips of speech with music 5 dB below it, eight in English and six in South Asian languages, and the same clips as film scenes with sound effects. The median, with the worst clip in brackets:

| | Music left, speech | Voice clarity, speech | Music left, film | Voice clarity, film |
| --- | --- | --- | --- | --- |
| NoMusic 3.1.1 | −22.7 dB (−16.3) | 0.82 (0.63) | −26.9 dB (−17.3) | 0.53 (0.20) |
| **Cleanest mode** | **−26.8 dB (−20.1)** | **0.92 (0.83)** | **−27.5 dB (−20.9)** | **0.66 (0.43)** |
| Quick mode | −21.1 dB (−16.0) | 0.84 (0.69) | not tested | not tested |
| Quick mode, light model | −17.4 dB (−12.0) | 0.75 (0.63) | not tested | not tested |

*Music left: lower is better; −20 dB means a hundredth of its energy remains. Voice clarity is extended STOI, from 0 to 1; higher is better.*

![Voice clarity for each of the 14 speech clips. The cleanest mode is higher than NoMusic on every one.](docs/images/clarity.png)

The short version: **the cleanest mode keeps voices clearer on every clip; quick mode is about level with NoMusic; on a slow or busy computer, NoMusic is as good or better.**

These scores come from sound files, not from live playback. Three clips were also recorded live in Chrome and landed within 0.6 dB of their file scores. [How it was measured](docs/testing.md#how-the-results-were-measured), with every clip's score.

## How it works

```mermaid
flowchart LR
  tab["The tab"] -- sound --> worklet["Audio worklet<br/>fixed delay"]
  worklet --> scnet["SCNet<br/>separates the voice"]
  scnet --> fast["FastEnhancer<br/>turns leftovers down"]
  fast --> gate["Gate<br/>silence when nobody speaks"]
  gate --> ears["Your ears"]
  tab -- picture --> canvas["Frames held on a canvas<br/>for the same delay"]
  canvas --> eyes["Your eyes"]
```

Chrome hands the tab's sound to the extension and stops playing it. From then on, only what the extension plays is heard, so **a failure ends in silence, not in music**. SCNet needs to hear a little ahead, so the sound runs 2 to 4 seconds late, and the picture is held back by exactly as much.

At the start it times the models on your computer and picks a mode:

| | Cleanest | Quick |
| --- | --- | --- |
| Models | SCNet, then FastEnhancer, then the gate | FastEnhancer alone |
| Delay | 2 to 4 seconds, picture and sound together | 0.13 to 0.46 seconds |
| Used for | Lectures, news, documentaries, films | Shorts and reels, players inside other pages, slow computers |

It steps down when the computer can't keep up, and tries again later. **More** on the sign shows the mode and lets you stay in quick mode.

The full design, with what had to be found out by trying, is in [docs/architecture.md](docs/architecture.md).

## What it can't do

- **Quran recitation: turn it off.** There is no music to remove, and quick mode damages it. On four pieces from three recordings, 32 to 93% of the moments with a voice came out at least 10 dB too quiet.
- **Netflix, Disney+ and other locked videos (DRM).** It says so and stays silent. We don't work around locks.
- **Phones.** Chrome on phones has no extensions like this one.
- **Singing.** It keeps voices, so it keeps singers.
- **Other sounds.** Footsteps, rain, crowds and engines go too, or are turned well down.
- **Every last scrap.** Now and then half a second of music gets through softly, mostly just after it starts.
- **Whispering under loud music.** Words can be lost.
- **A computer that is fully busy.** Parts of the sound go missing, in gaps of about half a second, and the sign says so.
- **Two tabs at once.** Starting it in a second tab pauses and mutes the first.

<details>
<summary>Smaller limits and known faults</summary>

- **Updating or switching off the extension while a video plays.** That video is paused, but the tab isn't muted, so the next one plays with its music.
- **A site that mutes its own video for a moment.** In the cleanest mode, up to three seconds of speech are lost then. There is a test for it, marked as not fixed.
- **Following a link to another website.** The sound stays cleaned, in quick mode, but no sign appears there. Click the icon off and on.
- **Casting to a TV.** The TV plays the video by itself, music and all. The extension tries to pause it and says why. It can't on every site.
- **A page it can't start on** still plays its music. A small window tells you.
- **Jumping.** The cleanest mode needs its few seconds again after every jump, and the site's progress bar runs that far ahead of the picture.

</details>

<details>
<summary>What has been tried, and what hasn't</summary>

All 33 tests in Chrome passed with 3.0.3 on 27 December, on our own test pages. They measure time, so a busy laptop shows: in three more runs on 30 December, beside other heavy work, every test passed at least once, but each run had one that didn't. The cleanest mode started too late, or half a second of sound was missing at the start.

Real websites were tried with earlier versions, by a test program that was mostly signed out:

| | |
| --- | --- |
| Facebook | Cleanest mode, 32 seconds |
| Instagram reels, TikTok | Quick mode, 40 seconds |
| YouTube | Cleanest mode, 10 seconds. YouTube stops videos in a test browser |
| A 31-minute film | Quick mode, 0.8 seconds of sound lost |
| A nine-minute film | Cleanest mode for almost all of it, then quick mode when the laptop got busy, with about 3 seconds lost |

Not tried: 3.0.3 on those websites, most other websites, cartoons, a slow laptop, a real TV.

</details>

If something goes wrong on a site you use, [please report it](https://github.com/rakeenA/halalvideomusicremover/issues/new/choose).

## Privacy

**Nothing you watch is saved or sent.** The models are inside the extension, and its [content security policy](extension/manifest.json) lets it connect to nothing but itself. It only touches a tab where you clicked.

| Permission | Why |
| --- | --- |
| `activeTab` | Work in the tab where you click the icon |
| `tabCapture` | Take over that tab's sound to clean it |
| `offscreen` | Clean the sound in a hidden page of its own |
| `scripting` | Hold the picture and captions back, pause and restart the video, show the sign |
| `storage` | Remember that you agreed and which mode you chose. Until Chrome closes, also which tabs it cleaned or muted |
| One other site, *only if you allow it* | Get the cleanest voices in a player from that site inside another page. Asked for one site at a time |

Chrome may warn that it can "read and change all your data on all websites". That is Chrome's wording for `tabCapture`.

Each time you turn it on, it plays one tone of 0.03 seconds in the page, very soft and too high for most people to hear. It times how late the sound arrives, so that picture and voices match. If it isn't picked up, it plays once more.

## Development

No bundler, no framework, no `npm install`: the extension is plain JavaScript, and the one library it uses is fetched once and checked against a fixed hash. You need Node.js 22.2 or newer.

```sh
git clone --filter=blob:none https://github.com/rakeenA/halalvideomusicremover.git
cd halalvideomusicremover
node tools/build.mjs           # makes extension/ ready to load
node --test test/*.test.mjs    # 106 tests, no browser needed, about 20 seconds
```

- [docs/architecture.md](docs/architecture.md): the design and the reasons behind it
- [docs/testing.md](docs/testing.md): the stand-in for Chrome, the random stories, the tests in a real Chrome, the measurements
- [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md)
- [spike/](spike/): the experiments that led here

## The earlier tools

This repository began in 2025 as a Python program that downloaded a video and removed its music. That program is kept on the [`v1-python`](https://github.com/rakeenA/halalvideomusicremover/tree/v1-python) branch and in the [v1.0.0 release](https://github.com/rakeenA/halalvideomusicremover/releases/tag/v1.0.0). A rewrite that cleans video files on your computer, never released, is on [`rebuild-v2`](https://github.com/rakeenA/halalvideomusicremover/tree/rebuild-v2).

## Credits and licence

Directed, designed and tested by [rakeenA](https://github.com/rakeenA), built with Claude, Anthropic's AI. It stands on [SCNet](https://github.com/starrytong/SCNet), [FastEnhancer](https://github.com/aask1357/fastenhancer), [Silero VAD](https://github.com/snakers4/silero-vad) and [ONNX Runtime](https://onnxruntime.ai).

The code is [GPL-3.0](LICENSE). The models keep their own terms, listed in [THIRD_PARTY.md](THIRD_PARTY.md). One of them, FastEnhancer, was partly trained on data for non-commercial use, and its author says that **using its weights commercially is at your own risk**. This extension is free and sells nothing.

The Moon in the demo is from NASA's Scientific Visualization Studio. The narrator is Mark F. Smith, reading H. G. Wells for LibriVox (public domain).
