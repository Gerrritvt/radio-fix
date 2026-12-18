import numpy as np
B = 32; FPS = 50
def load(p): return np.fromfile(p, np.float32).reshape(-1, B)
def prep(w):
    w = w - w.mean(0, keepdims=True); n = np.linalg.norm(w); return w / n if n else w
def scan(F, tpl, a=0, b=None):
    """Score (zelfde als Matcher) van template tpl tegen F[a:b], per eindframe."""
    L = len(tpl); t = prep(tpl); b = len(F) if b is None else b
    from numpy.lib.stride_tricks import sliding_window_view
    W = sliding_window_view(F[a:b], (L, B))[:, 0]            # (n, L, B)
    W = W - W.mean(1, keepdims=True)
    num = np.einsum('nlb,lb->n', W, t)
    den = np.sqrt(np.einsum('nlb,nlb->n', W, W))
    return np.arange(a + L - 1, a + L - 1 + len(num)), num / np.maximum(den, 1e-9)

def fastscan(F, tpl):
    """Zelfde score als scan(), voor de hele F tegelijk (via FFT). Index = eindframe."""
    from scipy.signal import fftconvolve
    L = len(tpl); t = prep(tpl)
    num = fftconvolve(F, t[::-1], mode='valid', axes=0).sum(1)        # (n,)
    cs = np.vstack([np.zeros((1, B)), np.cumsum(F.astype(np.float64), 0)])
    cs2 = np.vstack([np.zeros((1, B)), np.cumsum(F.astype(np.float64) ** 2, 0)])
    s1 = cs[L:] - cs[:-L]; s2 = cs2[L:] - cs2[:-L]
    var = (s2 - s1 ** 2 / L).sum(1)
    sc = num / np.sqrt(np.maximum(var, 1e-9))
    return np.arange(L - 1, L - 1 + len(sc)), sc
