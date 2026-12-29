# Testing

| | Needs | Takes | Checks |
| --- | --- | --- | --- |
| `node --test test/*.test.mjs` | Node.js 22.2 or newer | about 20 seconds | 106 tests of the real files, with a stand-in for Chrome and the sound hardware. Runs on every push |
| `node --test test/browser/extension.test.mjs` | Chrome, FFmpeg with `flite` | about 4 minutes | 33 tests in a real Chrome, with the real models. Run by hand before a release |

Run `node tools/build.mjs` once first: it fetches ONNX Runtime Web and checks its hash.

## Without a browser

The extension's own files run unchanged. Everything around them is pretended:

- [fake-chrome.mjs](../test/helpers/fake-chrome.mjs) is Chrome's side: tabs, capture, muting, messages, storage, a service worker that falls asleep, parts that crash.
- [fake-sound.mjs](../test/helpers/fake-sound.mjs) is the rest of the computer: a clock that only moves when told, a loudspeaker that can break, video players, and a viewer who notes what is heard and seen. An hour of sleep or a three-hour film passes in a moment.

| File | Asks |
| --- | --- |
| [sound.test.mjs](../test/sound.test.mjs) | Does the sound path add up, sample by sample, also when the computer is busy? |
| [messages.test.mjs](../test/messages.test.mjs) | Can anything but the viewer's click bring the music back, or start cleaning? |
| [life.test.mjs](../test/life.test.mjs) | Sleep, headphones pulled out, a second tab, a site that swaps its player |
| [players.test.mjs](../test/players.test.mjs) | Adverts, feeds of short videos, jumps, slow loading, three hours of it |
| [orders.test.mjs](../test/orders.test.mjs) | Random stories: see below |
| [package.test.mjs](../test/package.test.mjs) | No network calls, no unused permissions, no test tools, licences included |

One of the 106 is marked `todo`: a known fault that isn't fixed yet (a site that mutes its own video for a moment).

### Random stories

Most of the worst faults needed two or three events in an unlucky order: a click in one tab while another is letting go. So [orders.test.mjs](../test/orders.test.mjs) invents stories of clicks, crashes, page changes and closed tabs, plays each one, and checks two things: no tab that should be clean was ever heard, and the icon and the sign told the truth. A story that fails is shortened to its smallest form and printed, ready to play again:

```sh
ORDERS=1500 SEED=7 node --test test/orders.test.mjs     # look wider
STORY="0 click 1, 300 click 2" node --test test/orders.test.mjs
```

The usual run plays up to 200 stories and passes. A run of 1,500 on 27 December 2026 still found 9 faults, most of them a wrong icon or sign after a crash. In one, music came back: the sound part has to crash just after a click in a second tab.

## In a real Chrome

```sh
node test/browser/make-media.mjs
node --test test/browser/extension.test.mjs
```

- Chrome is looked for in its usual place on Windows. Anywhere else, put its path in `CHROME`.
- The test videos are made by FFmpeg: a spoken word and a white flash together every two seconds, over a pulsing hiss. The tests listen for the word and look for the flash, so they measure how far picture and sound are apart.
- They run in a fresh profile, without sound from the loudspeakers. The extension has no test tools in it: [rig.mjs](../test/helpers/rig.mjs) makes a copy with a few lines added, so that the tests can listen in.
- On a slow or busy computer the cleanest mode never starts. `PRETEND=1` puts a stand-in where the big model goes, and checks everything around it.
- [test/try.mjs](../test/try.mjs) presses the button on any page and prints what happens.

These tests measure time, and need a computer with room for the big model. That is why they aren't part of every push. They can be started by hand under **Actions, Tests in Chrome**.

## How the results were measured

The comparison in the README is made by [spike/compare.py](../spike/compare.py). Every score is in [results.csv](results.csv).

- **Clips.** Fourteen 30-second pieces from Divide and Remaster (DnR) test material, eight in English and six in South Asian languages, where voice, music and effects exist separately. "Speech" is the voice with the music 5 dB below it. "Film" is the original mix with its effects. Several clips share the same music, so this is fewer than fourteen different pieces.
- **Music left.** The part of the output that can be explained by the music and not by the voice, relative to the music that went in ([metrics.py](../spike/metrics.py)). −20 dB is a hundredth of the energy.
- **Voice clarity.** Extended STOI against the voice alone, from 0 to 1.
- **NoMusic.** Version 3.1.1 with both of its stages, run on the same files.
- **This extension.** Quick mode is the extension's own code from end to end. For the cleanest mode, SCNet ran in Python in the same slices, but hearing 0.3 seconds ahead instead of 0.2. Everything after it is the extension's own code.

### Does it hold live?

Three of the clips were played in Chrome and recorded as a viewer would hear them, in the cleanest mode, on a laptop with an Intel i5-13420H that was about a third busy. NoMusic's numbers are from files of the same clips.

| | Music left, live | NoMusic | Voice clarity, live | NoMusic |
| --- | --- | --- | --- | --- |
| Speech over music | −27.5 dB | −19.3 dB | 0.91 | 0.81 |
| Speech over music, second clip | −30.2 dB | −26.8 dB | 0.92 | 0.79 |
| Film scene | −34.8 dB | −34.3 dB | 0.75 | 0.54 |

There were no gaps, picture and sound ran 3.1 seconds late together, and the scores were within 0.6 dB of the same clips' file scores. This was before 3.0.1 and hasn't been repeated since.
