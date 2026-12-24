"""How well can the words be understood? Let a speech recogniser listen, before and after.

    python bench/transcribe.py original scnet

Uses faster-whisper on the sounds saved by evaluate.py. The clean recording's own
transcript is the reference, so a mistake the recogniser makes there is not counted.
"""

import json
import re
import sys
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

SOUND = Path("bench/results/sound")


def words(text: str) -> list[str]:
    return re.sub(r"[^\w\s]", " ", text.lower()).split()


def word_errors(reference: list[str], heard: list[str]) -> int:
    row = list(range(len(heard) + 1))
    for i, expected in enumerate(reference, 1):
        last, row[0] = row[0], i
        for j, got in enumerate(heard, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (expected != got))
    return row[-1]


def main() -> None:
    model = WhisperModel("large-v3-turbo", device="cpu", compute_type="int8", cpu_threads=8)

    def listen(path: Path, language: str | None = None):
        parts, info = model.transcribe(
            str(path), language=language, beam_size=1, condition_on_previous_text=False
        )
        return words(" ".join(part.text for part in parts)), info.language

    reference = {path.name: listen(path) for path in sorted((SOUND / "reference").glob("*.wav"))}
    print({name: (language, len(text)) for name, (text, language) in reference.items()}, flush=True)
    summary = {}
    for name in sys.argv[1:]:
        for scenario in ("speech over music", "film scene"):
            rates = {}
            for clip, (text, language) in reference.items():
                if len(text) >= 10:
                    heard, _ = listen(SOUND / name / scenario / clip, language)
                    rates[clip] = word_errors(text, heard) / len(text)
            summary[f"{name} / {scenario}"] = {
                "median": float(np.median(list(rates.values()))),
                "clips": rates,
            }
            print(name, scenario, f"median word errors {np.median(list(rates.values())):.1%}",
                  {k[:-4]: round(v, 2) for k, v in rates.items()}, flush=True)  # fmt: skip
    Path("bench/results/transcribe.json").write_text(json.dumps(summary, indent=1))


main()
