# Maakt jingles.js: gemiddelde vingerafdruk over alle (goed passende) voorkomens.
import sys, json, numpy as np; sys.path.insert(0, sys.argv[0].rsplit('/',1)[0])
from fx import *
F = load(sys.argv[1]); defs = json.loads(open(sys.argv[2]).read()); out = sys.argv[3]
res = []
for d in defs:
    s, e = int(d["ref"][0] * FPS), int(d["ref"][1] * FPS); L = e - s
    idx, sc = fastscan(F, F[s:e]); sc2 = sc.copy(); wins = []
    while True:
        k = sc2.argmax()
        if sc2[k] < d.get("avgMin", 0.85): break
        end = idx[k]; wins.append(F[end - L + 1:end + 1]); sc2[max(0, k-50):k+50] = 0
    T = np.mean(wins, 0)
    print(d["id"], "frames", L, "gemiddeld over", len(wins), "voorkomens")
    res.append({k: v for k, v in d.items() if k not in ("ref", "avgMin")} | {"frames": [round(float(v), 2) for v in T.ravel()]})
js = ("// Vingerafdrukken van STER-geluiden, gemaakt met tools/ uit een opname van 18-12-2026.\n"
      "// frames: 50 per seconde x 32 banden (log-energie), zie detector-core.js.\n"
      "window.RADIO_JINGLES = " + json.dumps({"made": "2026-12-18", "templates": res}, separators=(",", ":")) + ";\n")
open(out, "w").write(js); print("geschreven", out, len(js), "bytes")
