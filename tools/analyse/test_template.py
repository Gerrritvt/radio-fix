# Test templates op de hele opname: treffers binnen/buiten reclameblokken.
import sys, json, numpy as np; sys.path.insert(0, sys.argv[0].rsplit('/',1)[0])
from fx import *
F = load(sys.argv[1]); tpls = json.loads(sys.argv[2]); blocks = json.loads(sys.argv[3])
def inblock(t): return any(a <= t <= b for a, b in blocks)
for name, s, e in tpls:
    T = F[int(s*FPS):int(e*FPS)]; idx, sc = fastscan(F, T); tt = idx / FPS
    out = sc.copy(); out[[inblock(x) for x in tt]] = -1
    print(f"== {name} {s}-{e} ({len(T)} frames). max buiten blokken: {out.max():.3f} at {tt[out.argmax()]:.1f}")
    o = np.sort(out[out > -1]); print("   buiten: 99.99% =", f"{o[int(len(o)*0.9999)]:.3f}", " 99.9% =", f"{o[int(len(o)*0.999)]:.3f}")
    sc2 = sc.copy(); hits = []
    while True:
        k = sc2.argmax()
        if sc2[k] < 0.5: break
        hits.append((tt[k], sc2[k])); sc2[max(0,k-100):k+100] = 0
    for t, v in sorted(hits): print(f"   {t:8.2f} {v:.3f} {'BLOK' if inblock(t) else '----'}")
