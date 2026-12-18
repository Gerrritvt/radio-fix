# Welke stukjes (Ls s) uit de reclameblokken komen elders in de opname terug?
import sys, json, numpy as np; sys.path.insert(0, sys.argv[0].rsplit('/',1)[0])
from fx import *
F = load(sys.argv[1]); Ls = float(sys.argv[2]); thr = float(sys.argv[3])
ranges = json.loads(sys.argv[4]); L = int(Ls * FPS)
for a, b in ranges:
    for qs in np.arange(a, b, 0.25):
        q = int(qs * FPS); idx, sc = fastscan(F, F[q:q+L])
        st = idx / FPS - Ls + 1 / FPS          # starttijd van elke kandidaat
        sc[np.abs(st - qs) < 2] = 0
        hits = []
        while True:
            k = sc.argmax()
            if sc[k] < thr: break
            hits.append(f"{st[k]:.1f}({sc[k]:.2f})"); sc[max(0,k-100):k+100] = 0
        if hits: print(f"{qs:7.2f}: " + " ".join(sorted(hits, key=lambda h: float(h.split('(')[0]))), flush=True)
