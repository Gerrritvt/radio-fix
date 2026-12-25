# Voegt één vingerafdruk toe aan jingles.js (of vervangt hem), de andere blijven zoals ze zijn.
# Gemiddelde over de opgegeven stukken (beginseconde in de opname), allemaal `duur` seconden lang.
# Gebruik: python3 voeg_toe.py rec.f32 ../../jingles.js '{"id":...,"role":...,"label":...,"short":...,"threshold":0.8}' duur begin1 begin2 ...
import sys, re, json, numpy as np; sys.path.insert(0, sys.argv[0].rsplit('/',1)[0])
from fx import *
F = load(sys.argv[1]); path = sys.argv[2]; d = json.loads(sys.argv[3]); L = int(round(float(sys.argv[4]) * FPS))
T = np.mean([F[int(round(float(s) * FPS)):][:L] for s in sys.argv[5:]], 0)
js = open(path).read(); m = re.search(r"(window\.RADIO_JINGLES = )(\{.*\})(;)", js, re.S); J = json.loads(m.group(2))
J["templates"] = [t for t in J["templates"] if t["id"] != d["id"]] + [d | {"frames": [round(float(v), 2) for v in T.ravel()]}]
open(path, "w").write(js[:m.start()] + m.group(1) + json.dumps(J, separators=(",", ":")) + m.group(3) + js[m.end():])
print("geschreven", d["id"], L, "frames")
