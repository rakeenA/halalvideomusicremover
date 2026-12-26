<img src="extension/icons/128.png" width="72" alt="">

# Halal Music Remover

**Watch videos without the music. The voices stay.**

A free Chrome extension for your computer. Click its icon while a video plays: the music goes, people keep talking, and the picture stays in step. No account, no upload, no links to paste. For now, installing it takes a terminal and Node.js.

[Will it work for me?](#will-it-work-for-me) · [Install](#install) · [Use](#use) · [What it can't do](#what-it-cant-do) · [How good is it?](#how-good-is-it) · [Privacy](#privacy-and-permissions) · [For developers](#for-developers)

## Will it work for me?

| You want to use it on | |
| --- | --- |
| YouTube, Facebook, Instagram reels, TikTok | Yes, but each has only been [tried briefly](#what-hasnt-been-tried) |
| Other websites | It should: it cleans the sound of the tab, whatever the site. Most haven't been tried |
| Netflix, Disney+ and other locked videos | No |
| A phone, tablet or TV app | No |
| Cartoons | Not tried. Expect most sound effects to go, and songs to stay |
| A slow or busy computer | Yes, but less music goes and voices are less clear |
| Quran recitation | Turn it off. There is no music to remove, and much of the recitation can disappear |

Two things to know first:

- **Other sounds go too.** Footsteps, rain, crowds and engines are removed or turned well down along with the music.
- **Singing stays.** Singing is a voice. The extension takes out instruments; it doesn't judge songs.

## Install

It isn't in the Chrome Web Store and has no ready-made download yet. You need a computer with Chrome 116 or newer, and [Node.js](https://nodejs.org) 22.2 or newer (free).

1. [Download the code](https://github.com/rakeenA/halalvideomusicremover/archive/refs/heads/live-extension.zip) and unzip it somewhere it can stay.
2. Open a terminal in the unzipped folder, the one with `README.md` in it. On Windows 11, right-click inside the folder and choose **Open in Terminal**.
3. Type `node tools/build.mjs` and press Enter. It downloads one missing part, ONNX Runtime Web, and checks that it is the right file. Wait for "extension/ is ready".
4. In Chrome, open `chrome://extensions` and switch on **Developer mode** (top right).
5. Click **Load unpacked** and pick the `extension` folder inside the unzipped folder.
6. A page opens that says what the extension uses. Read it and press **I agree, turn it on**. Until then, the icon only opens that page.
7. Click the puzzle piece next to the address bar and pin **Halal Music Remover**.

Edge, Brave and other browsers built on Chromium should work too, but haven't been tried.

## Use

Play a video and click the icon, or press **Alt+Shift+M**. Do the same again to turn it off.

It is silent for a moment while it gets ready. Then a small sign on the video says **Music removed**. The extension picks one of two ways of working, and **More** on the sign tells you which:

| | Cleanest | Quick |
| --- | --- | --- |
| Voices | Clearest | A little less clear |
| Wait | Picture and sound run 2 to 4 seconds late, together | Almost none |
| Used for | Lectures, news, documentaries, films | Shorts and reels, players inside other pages, slow computers |

- **Cleanest** needs those few seconds again at every start and jump, and when you come back to the tab. The site's progress bar runs that far ahead of the picture. Captions wait with the picture on YouTube and other common players.
- **Quick** can always be chosen: **More**, then **Always quick**.

**When something goes wrong, it goes quiet.** If it breaks or your computer can't keep up, you hear silence, not the music. If cleaning ends without you asking, the tab is paused and muted. One exception: if it can't start on a page at all, that page still plays its music, and a small window tells you.

## What it can't do

- **Locked videos.** Netflix, Disney+ and other sites that lock their videos (DRM) aren't supported. It says so and keeps the tab silent until you turn it off. We don't work around locks.
- **Phones.** Chrome on phones has no extensions like this one.
- **Every last scrap of music.** Now and then half a second gets through softly, mostly just after the music starts or when it takes an instrument for a voice.
- **Singing.** It keeps voices, so it keeps singers.
- **Quran recitation in quick mode.** Much of it can disappear. On four pieces from three recordings, 32 to 93% of the moments with a voice came out at least 10 dB too quiet. The cleanest mode was much gentler on the two recordings it was tried on (clarity 0.96, where 1 is untouched). Turn the extension off.
- **Whispering under loud music**, or several people shouting over it. Words can be lost.
- **A computer that is fully busy.** When even quick mode can't keep up, parts of the sound go missing, in gaps of about half a second. The sign says so. Music doesn't get through.
- **Two tabs at once.** Starting it in a second tab stops it in the first, which is paused and muted. A sign there says so.
- **A TV or another screen.** If you cast a video, the TV plays it by itself, music and all. So the extension tries to pause it and says why. It can't on every site, and this hasn't been tried with a real TV.
- **Updating or switching off the extension while a video plays.** The video is paused once, but the tab isn't muted, so the next video plays with its music.
- **A site that mutes its own video for a moment.** In the cleanest mode, up to three seconds of speech are lost then.
- **Following a link to another website.** The sound stays cleaned, in quick mode, but no sign appears there and a video sent to a TV isn't paused. Click the icon off and on for the sign and the cleanest voices.

### What hasn't been tried

- **Version 3.0.3 isn't finished.** Its first run in Chrome, without the big voice model: 29 tests passed, 2 failed (one with a locked video, one with sound that came late on a busy laptop) and 2 were skipped. The other results here come from earlier versions.
- **Most websites, and most long videos.** A test program tried the four sites named above, for 10 to 40 seconds each.
- **A slow laptop.** We expect most to get Quick.
- **Nasheeds and other singing**, beyond one voices-only nasheed. The cleanest mode lost none of it but made it a little less clear (0.83, where 1 is untouched).
- **How well quick mode cleans film scenes.**

<details>
<summary>Exactly what was tried on real sites and long videos</summary>

- Facebook in the cleanest mode for 32 seconds.
- Instagram reels and TikTok in quick mode for 40 seconds.
- YouTube for 10 seconds with the real voice model, because YouTube stops videos in the test browser.
- Mostly signed out.
- A 31-minute video in quick mode, with version 3.0.2: 0.8 seconds of sound lost.
- A nine-minute film played twice in quick mode, with 0.07 seconds of sound lost in all.
- The cleanest mode played one film for nearly nine minutes, then dropped to quick mode when the laptop got busy, with about 3 seconds of sound lost at that point.

</details>

## How good is it?

We compared it with [NoMusic](https://github.com/mohamedsadiqaguenaou/NoMusic), another free extension that cleans the sound of any tab. **Cleanest keeps voices much clearer. On a slow or busy computer, NoMusic is as good or better.**

Fourteen 30-second clips with music and sound effects, eight in English and six in South Asian languages. Typical result, worst clip in brackets.

| | Music left, speech over music | Voice clarity | Music left, film scenes | Voice clarity |
| --- | --- | --- | --- | --- |
| NoMusic 3.1.1 | -22.7 dB (-16.3) | 0.82 (0.63) | -26.9 dB (-17.3) | 0.53 (0.20) |
| **Cleanest** | **-26.8 dB (-20.1)** | **0.92 (0.83)** | **-27.5 dB (-20.9)** | **0.66 (0.43)** |
| Quick | -21.1 dB (-16.0) | 0.84 (0.69) | not tested | not tested |
| Quick, light model for very slow or busy computers | -17.4 dB (-12.0) | 0.75 (0.63) | not tested | not tested |

**Music left:** lower is better. -20 dB means a hundredth of its energy remains. **Voice clarity** (ESTOI): from 0 to 1, higher is better.

Quick is about level with NoMusic. The light model is worse.

<details>
<summary>How this was measured, and three clips recorded live in Chrome</summary>

The table was scored from sound files. For Cleanest, the big model ran in Python, the way the extension runs it but hearing 0.3 seconds ahead instead of 0.2. The last steps, and all of Quick, are the extension's own code. Several clips share the same music, so this is fewer than fourteen different pieces.

Three of the clips were also played in Chrome and recorded as you would hear them, in the cleanest mode, on a laptop with an Intel i5-13420H that was about a third busy. NoMusic's numbers are from files of the same clips.

| | Music left, live | NoMusic | Voice clarity, live | NoMusic |
| --- | --- | --- | --- | --- |
| Speech over music | -27.5 dB | -19.3 dB | 0.91 | 0.81 |
| Speech over music, second clip | -30.2 dB | -26.8 dB | 0.92 | 0.79 |
| Film scene | -34.8 dB | -34.3 dB | 0.75 | 0.54 |

There were no gaps, picture and sound ran 3.1 seconds late together, and the scores were within 0.6 dB of the same clips' file scores. Fixes for busy computers were made after this recording, and it hasn't been repeated since.

</details>

## Privacy and permissions

**Nothing you watch is saved or sent.** The voice models are part of the extension, and it never contacts a server. It only works in a tab where you clicked.

Chrome may warn that it can "read and change all your data on all websites". That is Chrome's wording for `tabCapture`, the permission to take over a tab's sound.

| Permission | Why |
| --- | --- |
| `activeTab` | Work in the tab where you click the icon, on the site you clicked on |
| `tabCapture` | Take over that tab's sound to clean it |
| `offscreen` | Clean the sound in a hidden page of its own |
| `scripting` | Hold the picture and captions back, pause and restart the video, and show the small sign. It notices that you use the mouse or a key, never which key |
| `storage` | Remember that you agreed, and whether you chose Automatic or Always quick. Until Chrome closes, also which tabs it cleaned or muted |
| One other site, *only if you allow it* | Get the cleanest voices in a player from that site inside another page. It asks for one site at a time, and only `http` and `https` pages. If you say no, that player is cleaned in quick mode |

Each time you turn it on, it plays one tone in the page: 0.03 seconds, very soft and too high for most people to hear. It times how late the sound arrives, so that picture and voices match. If the tone isn't picked up, the next page you open in that tab plays it once more.

## For developers

A voice-separation model (SCNet) and a small speech model (FastEnhancer) run on the computer's processor, inside the extension. [How it works](docs/how-it-works.md) explains the design. [spike/](spike/) holds the experiments, and the scripts behind the numbers above.

To run the tests you need Node.js, Chrome, and FFmpeg with its `flite` voice for the test videos:

```
node tools/build.mjs
node --test test/*.test.mjs
node test/browser/make-media.mjs
node --test test/browser/extension.test.mjs
```

- The tests look for Chrome in its usual place on Windows. Anywhere else, put its path in `CHROME`.
- The first tests need no browser. They run the real files with a stand-in for Chrome and the sound hardware: sleep and wake, headphones pulled out, two tabs, impatient clicks, messages that don't come from us. They take a few minutes.
- The browser tests use the real models, in a copy of the extension with a few lines added so that they can listen in ([rig.mjs](test/helpers/rig.mjs)). The extension itself has no test tools in it.
- On a slow or busy computer the cleanest mode never starts. Set `PRETEND=1` to put a stand-in where the big model goes and check everything around it.

## Credits and licences

Built with Claude, Anthropic's AI, directed by [Rakeen](https://github.com/rakeenA). It stands on [SCNet](https://github.com/starrytong/SCNet), [FastEnhancer](https://github.com/aask1357/fastenhancer), [Silero VAD](https://github.com/snakers4/silero-vad) and [ONNX Runtime](https://onnxruntime.ai). [Who made what, and under which licence](THIRD_PARTY.md).

The code here is [GPL-3.0](LICENSE). The models have their own terms. FastEnhancer's author says some of its training data was for non-commercial use, so **using its weights commercially is at your own risk**. This extension is free and sells nothing.

An earlier version cleaned video files instead of websites. It is kept on the [`rebuild-v2`](https://github.com/rakeenA/halalvideomusicremover/tree/rebuild-v2) branch.
