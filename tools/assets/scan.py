"""Cuts the cliff scan into a straight, tileable strip that src/world/stacks.ts bends around each rock.

Writes public/world/scan.bin (counts, positions, normals, uvs, indices) and the scan's maps as surfaces.
In the strip x runs 0..1 along the cliff, y runs 0..1 from foot to top, z is metres outward.
"""
import json, struct, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d

HERE = Path(__file__).parent
SRC = HERE / 'cache/bluff'
OUT = HERE / '../../public/world'
X0, X1 = -7.5, 8.5

tmp = SRC / 'strip.glb'
subprocess.run(['npx', '--yes', '@gltf-transform/cli@4', 'weld', str(SRC / 'model.gltf'), str(tmp)], check=True, stdout=subprocess.DEVNULL)
subprocess.run(['npx', '--yes', '@gltf-transform/cli@4', 'simplify', str(tmp), str(tmp), '--ratio', sys.argv[1] if len(sys.argv) > 1 else '0.1', '--error', '0.01'], check=True, stdout=subprocess.DEVNULL)
raw = tmp.read_bytes()
n = struct.unpack_from('<I', raw, 12)[0]
g = json.loads(raw[20:20 + n])
blob = raw[28 + n:]


def read(i):
    a = g['accessors'][i]
    v = g['bufferViews'][a['bufferView']]
    kind = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[a['componentType']]
    w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    size = np.dtype(kind).itemsize
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = v.get('byteStride', size * w)
    return np.ndarray((a['count'], w), kind, blob, off, (stride, size)).copy()


p = g['meshes'][0]['primitives'][0]
P, N, UV, I = read(p['attributes']['POSITION']), read(p['attributes']['NORMAL']), read(p['attributes']['TEXCOORD_0']), read(p['indices']).reshape(-1, 3)

bins = np.linspace(X0 - 1, X1 + 1, 37)
mid = (bins[:-1] + bins[1:]) / 2
top, bot, front = [], [], []
for a, b in zip(bins[:-1], bins[1:]):
    s = P[(P[:, 0] >= a) & (P[:, 0] < b)]
    top.append(np.percentile(s[:, 1], 97)); bot.append(np.percentile(s[:, 1], 3)); front.append(np.median(s[:, 2]))
top, bot, front = (gaussian_filter1d(np.array(q), 1.5, mode='nearest') for q in (top, bot, front))
x = P[:, 0]
t, b, f = (np.interp(x, mid, q) for q in (top, bot, front))
Q = np.c_[(x - X0) / (X1 - X0), (P[:, 1] - b) / (t - b), P[:, 2] - f]

keep = ((Q[I][:, :, 0] > -0.04) & (Q[I][:, :, 0] < 1.04)).all(1)
I = I[keep]
used, inv = np.unique(I, return_inverse=True)
Q, N, UV, I = Q[used], N[used], UV[used], inv.reshape(-1, 3)
print(len(Q), 'vertices', len(I), 'triangles', 'height', float((top - bot).mean()), 'z', np.percentile(Q[:, 2], [2, 50, 98]))
with open(OUT / 'scan.bin', 'wb') as o:
    o.write(struct.pack('<II', len(Q), len(I)))
    for arr in (Q, N, UV):
        o.write(arr.astype('<f4').tobytes())
    o.write(I.astype('<u4').tobytes())
for src, role in (('diff', 'color'), ('nor_gl', 'normal'), ('arm', 'arm')):
    Image.open(next((SRC / 'textures').glob(f'*_{src}_*'))).convert('RGB').save(OUT / 'surfaces' / f'scan_{role}.webp', quality=90, method=5)
meta = json.loads((HERE / 'cache/meta.json').read_text())['bluff']
record = json.loads((OUT / 'assets.json').read_text())
record['surfaces']['scan'] = {'asset': meta['asset'], 'source': f"https://polyhaven.com/a/{meta['asset']}", 'authors': meta['authors'], 'pixels': 2048,
                              'note': 'cut into a strip by tools/assets/scan.py and bent around each rock'}
(OUT / 'assets.json').write_text(json.dumps(record, indent=1) + '\n')
