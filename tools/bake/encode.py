"""Denoises the baked atlases, fills stone samples that fell inside masonry and keeps all six probe directions."""
import json
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import uniform_filter

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / 'tools/bake/cache'
OUT = ROOT / 'public/world'
head = json.loads((CACHE / 'world.json').read_text())
Y = np.array([.2126, .7152, .0722])

def clean(name):
    rgb = np.load(CACHE / name)
    lit = (rgb.sum(-1) > 0).astype('f4')
    w = uniform_filter(lit, 5)
    soft = np.stack([uniform_filter(rgb[..., k] * lit, 5) for k in range(3)], -1) / np.maximum(w, 1e-3)[..., None]
    return np.where(lit[..., None] > 0, soft, 0), lit


full, lit = clean('light.npy')
bare, _ = clean('bare.npy')
top = float(np.percentile(bare.max(-1)[lit > 0], 99.7))
for name, rgb in (('light', full), ('bare', bare)):
    code = np.clip(rgb / top, 0, 1)
    code = np.where(code <= .0031308, code * 12.92, 1.055 * code ** (1 / 2.4) - .055)
    Image.fromarray(np.rint(code[::-1] * 255).astype('uint8')).save(OUT / f'{name}.webp', quality=92, method=5)
print('atlas range', top, 'mean', full[lit > 0].mean(0), bare[lit > 0].mean(0))

blob = (CACHE / 'world.bin').read_bytes()
n = head['stones']
st = np.load(CACHE / 'stones.npy').astype('f8').reshape(n, 2, 3)
at = np.frombuffer(blob, '<f4', n * 12, head['samples']).reshape(n, 2, 6)[..., :3].astype('f8')
for side in range(2):
    P, V = at[:, side], st[:, side]
    good = V.max(1) > 1e-3
    print('stone side', side, 'dark', int((~good).sum()), 'mean', V[good].mean(0))
    G, GV = P[good], V[good]
    out = V.copy()
    for i in range(n):
        d = ((G - P[i]) ** 2).sum(1)
        near = np.argpartition(d, 6)[:6]
        avg = GV[near].mean(0)
        out[i] = V[i] * .5 + avg * .5 if good[i] else avg
    st[:, side] = out
st.astype('<f4').tofile(OUT / 'stones.bin')

g = head['grid']
nx, ny, nz = g['counts']
steps = [((0, 1, 0), 4.), ((1, 0, 0), 1.), ((-1, 0, 0), 1.), ((0, 0, 1), 1.), ((0, 0, -1), 1.), ((0, -1, 0), .2)]


def filled(name):
    vals = np.load(CACHE / f'{name}.npy').astype('f8')
    inside = vals.max((1, 2)) < 1e-4
    vol = vals.reshape(nz, ny, nx, 6, 3)
    ok = (~inside).reshape(nz, ny, nx)
    print(name, 'probes inside stone', int(inside.sum()), 'of', len(inside))
    while not ok.all():
        acc = np.zeros_like(vol)
        wt = np.zeros(ok.shape)
        for (dz, dy, dx), k in steps:
            src = np.roll(vol * ok[..., None, None], (-dz, -dy, -dx), (0, 1, 2))
            has = np.roll(ok, (-dz, -dy, -dx), (0, 1, 2)).astype(float)
            for ax, d in enumerate((dz, dy, dx)):
                if d:
                    idx = [slice(None)] * 3
                    idx[ax] = -1 if d > 0 else 0
                    has[tuple(idx)] = 0
            acc += src * (has * k)[..., None, None]
            wt += has * k
        new = (~ok) & (wt > 0)
        vol[new] = acc[new] / wt[new][:, None, None]
        ok |= new
    return vol


bare_f, held_f = filled('probes'), filled('held')
scale = float(np.percentile(np.concatenate([bare_f, held_f]), 99.9)) * 1.05
with open(OUT / 'probes.bin', 'wb') as f:
    for vol in (held_f, bare_f):
        for a in range(6):
            code = np.sqrt(np.clip(vol[..., a, :] / scale, 0, 1))
            rgba = np.concatenate([code, np.ones(code.shape[:3] + (1,))], -1)
            f.write(np.rint(rgba * 255).astype('u1').tobytes())
print('probe scale', scale, 'per direction bare', (bare_f @ Y).mean((0, 1, 2)).round(3), 'held', (held_f @ Y).mean((0, 1, 2)).round(3))
json.dump({**g, 'stamp': head['stamp'], 'atlas': head['atlas'], 'stones': n, 'directions': ['+x', '-x', '+y', '-y', '+z', '-z'],
           'states': ['standing', 'fallen'], 'encoding': 'sqrt(light / scale)',
           'range': round(top, 5), 'scale': round(scale, 5),
           'open': round(float(np.percentile(bare_f[..., 2, :] @ Y, 95)), 5)}, open(OUT / 'light.json', 'w'), indent=1)
