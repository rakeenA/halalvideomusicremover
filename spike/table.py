"""Medians and worst clips from results/scores.jsonl.   python table.py [method,method]"""
import json, sys, numpy as np
rows = {(r["method"], r["scene"], r["clip"]): r for r in map(json.loads, open("results/scores.jsonl"))}
want = sys.argv[1].split(",") if len(sys.argv) > 1 else list(dict.fromkeys(k[0] for k in rows))
for kind in ("speech", "film", "voice", "music"):
    for name in want:
        r = [v for k, v in rows.items() if k[:2] == (name, kind)]
        if r: print(f"{kind:7}{name:26}{len(r):3} clips ", *(f"{t} {np.median(v):.{d}f} ({(max if t == 'left' else min)(v):.{d}f}) " for t, d in (("left", 1), ("accuracy", 1), ("clarity", 2)) if (v := [x[t] for x in r if t in x])))
