"""Score separators on sound whose speech and music are known separately.

    python bench/evaluate.py scnet mrx --clips .downloads/dnr/eng .downloads/dnr/inc

Clips are folders from Divide and Remaster v3 (CC BY-SA 4.0), each with
``speech``, ``music`` and ``sfx`` recordings. See bench/README.md for how to get them.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import time
import wave
from pathlib import Path

import numpy as np
from pystoi import stoi

from candidates import CANDIDATES
from halal_music_remover.overlap import clean_stream
from metrics import db, energy, music_left, si_sdr

RATE = 44100


def load(path: Path, start: float = 0, seconds: float = 1e6) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", str(start), "-t", str(seconds), "-i", str(path),
         "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
        check=True, capture_output=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, "<f4").copy()


def save(path: Path, sound: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as file:
        file.setparams((1, 2, RATE, 0, "NONE", ""))
        file.writeframes((np.clip(sound, -1, 1) * 32767).astype("<i2").tobytes())


def run(separator, mix: np.ndarray) -> np.ndarray:
    return np.concatenate([c for _, c in clean_stream([mix[None]], separator)], axis=1)[0]


def score(out, speech, music, effects) -> dict[str, float]:
    result = {}
    others = [part for part in (speech, effects) if part.any()]
    if music.any():
        if others:
            result["music_left_db"] = music_left(out, others, music)
        else:
            result["music_left_db"] = db(energy(out) / energy(music))
    if speech.any():
        result["speech_sisdr_db"] = si_sdr(out, speech)
        result["speech_estoi"] = float(stoi(speech, out, RATE, extended=True))
    return result


def scenarios(speech, music, effects):
    """The same recordings, mixed the ways videos really are."""
    nothing = np.zeros_like(speech)
    under = music * np.sqrt(energy(speech) / energy(music)) * 10 ** (-5 / 20)
    yield "speech over music", speech, under, nothing
    yield "film scene", speech, music, effects
    yield "speech only", speech, nothing, nothing
    yield "music only", nothing, music, nothing


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("names", nargs="+", choices=CANDIDATES)
    parser.add_argument("--clips", type=Path, nargs="+", required=True)
    parser.add_argument("--start", type=float, default=10)
    parser.add_argument("--seconds", type=float, default=30)
    parser.add_argument("--save", type=Path, default=Path("bench/results"))
    args = parser.parse_args()
    folders = [c for root in args.clips for c in sorted(root.iterdir()) if (c / "speech.flac").is_file()]
    args.save.mkdir(parents=True, exist_ok=True)

    for name in args.names:
        separator = CANDIDATES[name]()
        rows = []
        for clip in folders:
            parts = [load(clip / f"{p}.flac", args.start, args.seconds) for p in ("speech", "music", "sfx")]
            if min(energy(p) for p in parts[:2]) < 1:
                continue  # this stretch has no speech or no music to measure
            for scenario, speech, music, effects in scenarios(*parts):
                began = time.perf_counter()
                out = run(separator, speech + music + effects)
                took = time.perf_counter() - began
                label = f"{clip.parent.name}-{clip.name}"
                save(args.save / "sound" / name / scenario / f"{label}.wav", out)
                if name == "original" and scenario == "speech only":
                    save(args.save / "sound" / "reference" / f"{label}.wav", speech)
                row = {"clip": label, "scenario": scenario, "seconds_per_second": took / args.seconds}
                rows.append(row | score(out, speech, music, effects))
            print(name, label, flush=True)
        summary = {}
        for scenario in dict.fromkeys(row["scenario"] for row in rows):
            mine = [row for row in rows if row["scenario"] == scenario]
            keys = [key for key in mine[0] if key not in ("clip", "scenario")]
            summary[scenario] = {"clips": len(mine)} | {
                key: {
                    "median": round(float(np.median([r[key] for r in mine])), 3),
                    "worst": round(float((max if key.startswith("music") else min)(r[key] for r in mine)), 3),
                }
                for key in keys
            }
            line = "  ".join(f"{k}={v['median']:.2f}" for k, v in summary[scenario].items() if k != "clips")
            print(f"== {name:9} {scenario:18} n={len(mine)}  {line}", flush=True)
        (args.save / f"{name}.json").write_text(json.dumps({"summary": summary, "clips": rows}, indent=1))


if __name__ == "__main__":
    main()
