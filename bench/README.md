# Measuring how well it works

The numbers in the main README come from here. You need a copy of the test recordings, which are not included.

## Recordings

[Divide and Remaster v3](https://zenodo.org/records/12702476) (CC BY-SA 4.0) has one-minute scenes with speech, music and sound effects recorded separately, so the right answer is known. The numbers use seconds 10 to 40 of the first clips in two of its test sets: eight from [English](https://zenodo.org/records/12702476) and six from [Indo-Aryan languages](https://zenodo.org/records/12702448). Put each clip's folder in one place:

```
clips/eng/000000/speech.flac  music.flac  sfx.flac
```

Each archive is about 31 GB. Reading only the first 250 MB of it is enough for the clips used here.

## Running

```
pip install -e ".[bench]"
python bench/evaluate.py original scnet --clips clips/eng clips/inc
```

Add `htdemucs`, `mrx` or `tiger` to compare the other models. `candidates.py` says which files they need in `.downloads/models`.

`transcribe.py` measures how many words a speech recogniser gets wrong, and needs `faster-whisper`.

## What is measured

| Number | Meaning |
| --- | --- |
| Music left | How much of the music is still there, in dB. -10 dB is a tenth of its energy, -20 dB a hundredth, -30 dB a thousandth. |
| Speech clarity (ESTOI) | How understandable the speech is, from 0 to 1. The clean recording scores 1. |
| Speech accuracy (SI-SDR) | How closely the speech matches the clean recording, in dB. Higher is better. |

Four mixes are made from each clip:

- **Speech over music:** the speech with its music 5 dB quieter, as in a typical lecture or documentary.
- **Film scene:** speech, music and effects at the levels of the original scene, where speech is often the quietest of the three.
- **Speech only** and **music only.**
