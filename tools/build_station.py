#!/usr/bin/env python3
"""Prépare les données d'une station à partir d'un extrait cartographique ouvert.

    python3 tools/build_station.py isola-2000 SOURCE_DIR

SOURCE_DIR contient trois fichiers JSON :
  resort.json   objets OpenStreetMap / BD TOPO en coordonnées locales (mètres)
  terrain.json  altitudes (IGN RGE ALTI), lignes codées en différences, pas de 0,2 m
  forest.json   masque forêt, lignes codées en longueurs de plages

Seules les données géographiques brutes sont reprises (tracés, noms, altitudes).
Écrit data/<id>.json et data/<id>-relief.bin (Int16, décimètres, du nord au sud).
Dépendances : numpy, scikit-image, shapely
"""
import json, math, os, re, sys, unicodedata
import numpy as np
from shapely.geometry import LineString, Polygon
from skimage import measure

STATIONS = {
    'isola-2000': dict(
        nom='Isola 2000', massif='Mercantour', village=[7.1590, 44.1865],
        lat0=44.16, lon0=7.105, kx=79955.261, ky=111117.049, wx=7195.97, wy=5778.09,
        meteo=dict(lat=44.187, lon=7.157, alt=2000),
        bulletin='https://bulletinv3.lumiplan.pro/bulletin.php?station=isola-2000&lang=fr&isSoir=false&isMarge=false',
        webcams='https://isola2000.com/',
        # couleurs du bulletin de la station quand elles diffèrent d'OpenStreetMap
        couleurs={'Chapelle': 'bleue'},
        # nom sur la carte -> nom dans le bulletin
        alias={'Front de Neige 1': 'TK FRONT DE NEIGE', 'Front de neige 1': 'TAPIS FRONT DE NEIGE',
               'Front de neige 2': 'TAPIS FRONT DE NEIGE', 'Funi Express': 'FUNI EXPRESS'},
        parkings={'Village car park': 'Parking village', 'Upper village car park': 'Parking haut du village',
                  'Rue Terre Rouge car park': 'Parking Terre Rouge', 'P1': 'Parking P1', 'P2': 'Parking P2'},
    ),
}
COULEUR = {'green': 'verte', 'blue': 'bleue', 'red': 'rouge', 'black': 'noire'}
TYPE = {'Chairlift': 'Télésiège', 'Gondola': 'Télécabine', 'Drag lift': 'Téléski', 'Moving carpet': 'Tapis', 'Funicular': 'Funiculaire', 'Cable car': 'Téléphérique'}

sid, src = sys.argv[1], sys.argv[2]
C = STATIONS[sid]
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
load = lambda n: json.load(open(os.path.join(src, n + '.json')))
objets, Z = load('resort'), np.array([np.cumsum(r) / 5 for r in load('terrain')])
ny, nx = Z.shape
WX, WY = C['wx'], C['wy']


def slug(s):
    s = unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')

def alt(x, y):
    u = min(nx - 1.001, max(0, x / WX * nx - .5)); v = min(ny - 1.001, max(0, (1 - y / WY) * ny - .5))
    i, j = int(u), int(v); a, b = u - i, v - j
    return float((Z[j, i] * (1 - a) + Z[j, i + 1] * a) * (1 - b) + (Z[j + 1, i] * (1 - a) + Z[j + 1, i + 1] * a) * b)

pts = lambda f: list(zip(f[::2], f[1::2]))
geo = lambda x, y: [round(C['lon0'] + x / C['kx'], 6), round(C['lat0'] + y / C['ky'], 6)]

def reech(p, pas):
    """Points espacés d'au plus `pas` mètres, sommets d'origine conservés."""
    o = [p[0]]
    for a, b in zip(p, p[1:]):
        n = max(1, math.ceil(math.dist(a, b) / pas))
        o += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return o

def ligne(p, pas=20):
    return [geo(x, y) + [round(alt(x, y), 1)] for x, y in reech(p, pas)]

def mesures(p):
    """Longueur, altitudes et pente la plus forte tenue sur 60 m."""
    q = [(x, y, alt(x, y)) for x, y in reech(p, 10)]
    d = [0]
    for a, b in zip(q, q[1:]): d.append(d[-1] + math.dist(a[:2], b[:2]))
    pmax, j = 0, 0
    for i in range(len(q)):
        while d[i] - d[j] > 60: j += 1
        if d[i] - d[j] >= 40: pmax = max(pmax, (q[j][2] - q[i][2]) / (d[i] - d[j]))
    return dict(longueur=round(sum(math.dist(a, b) for a, b in zip(q, q[1:])) / 10) * 10, haut=round(q[0][2]), bas=round(q[-1][2]),
                pente=round((q[0][2] - q[-1][2]) / max(1, d[-1]) * 100), penteMax=round(pmax * 100))

out = dict(id=sid, **{k: C[k] for k in ('nom', 'massif', 'village', 'meteo', 'bulletin')},
           emprise=[C['lon0'], C['lat0'], round(C['lon0'] + WX / C['kx'], 6), round(C['lat0'] + WY / C['ky'], 6)],
           relief=dict(fichier=f'{sid}-relief.bin', nx=nx, ny=ny),
           pistes=[], remontees=[], liaisons=[], sommets=[], parkings=[])
vus = set()
def ident(base):
    i, n = base, 2
    while i in vus: i = f'{base}-{n}'; n += 1
    vus.add(i); return i

for o in objets:
    t = o['t']
    if t == 'piste':
        c = C['couleurs'].get(o['n'], COULEUR[o['c']])
        main = pts(o['main'])
        cle = lambda p: (tuple(p[0]), tuple(p[-1]))
        autres = [pts(s) for s in o['segs']]
        dans = set(main)
        out['pistes'].append(dict(id=ident('p-' + slug(o['n'])), nom=o['n'], couleur=c, **mesures(main), trace=ligne(main),
                                  variantes=[ligne(s) for s in autres if sum(q in dans for q in s) < len(s) - 1], bulletin=C['alias'].get(o['n'], o['n'])))
    elif t == 'lift':
        k = TYPE[o['k']]; p = pts(o['p']); L = LineString(p).length
        out['remontees'].append(dict(id=ident('r-' + slug(o['n'])), nom=o['n'], type=k, longueur=round(L / 10) * 10, bas=round(alt(*p[0])), haut=round(alt(*p[-1])),
                                     places=o.get('occ') or None, debit=o.get('cap') or None, rapide=bool(o.get('fast')), trace=[geo(*q) + [round(alt(*q), 1)] for q in p], bulletin=C['alias'].get(o['n'], o['n'])))
    elif t == 'link': out['liaisons'].append(dict(couleur=COULEUR[o['c']], trace=ligne(pts(o['p']))))
    elif t == 'peak' and o['n']: out['sommets'].append(dict(nom=o['n'], alt=o['e'], col=o['k'] == 'saddle', pos=geo(o['x'], o['y'])))
    elif t == 'parking' and o['n']: out['parkings'].append(dict(id=ident('k-' + slug(o['n'])), nom=C['parkings'].get(o['n'], o['n']), pos=geo(o['x'], o['y'])))

# ---- fond de carte : forêt, courbes de niveau, routes, eau, bâtiments
def cont(M, niveau):
    for c in measure.find_contours(np.pad(M, 1, mode='constant', constant_values=M.min()) if niveau == .5 else M, niveau):
        if niveau == .5: c = c - 1
        yield [((q[1] + .5) / nx * WX, (1 - (q[0] + .5) / ny) * WY) for q in c]

F = np.zeros((ny, nx))
for j, r in enumerate(load('forest')):
    i, v = 0, 0
    for n in r: F[j, i:i + n] = v; i += n; v = 1 - v
F = np.array(F, float)
fond = []
feat = lambda g, c, **p: fond.append(dict(type='Feature', properties=p, geometry=dict(type=g, coordinates=c)))
anneaux = [Polygon(p).buffer(0) for p in cont(F, .5) if len(p) > 6]
anneaux = sorted((a.simplify(5) for a in anneaux if a.area > 1500), key=lambda a: -a.area)
foret = None
for a in anneaux: foret = a if foret is None else foret.symmetric_difference(a)
for g in getattr(foret, 'geoms', [foret]):
    if g and g.geom_type == 'Polygon': feat('Polygon', [[geo(*q) for q in r.coords] for r in [g.exterior, *g.interiors]], k='foret')
k = np.ones(3) / 3
S = np.apply_along_axis(lambda m: np.convolve(np.pad(m, 1, 'edge'), k, 'valid'), 0, Z); S = np.apply_along_axis(lambda m: np.convolve(np.pad(m, 1, 'edge'), k, 'valid'), 1, S)
for h in range(int(Z.min() // 50 + 1) * 50, int(Z.max()), 50):
    for p in cont(S, h):
        if len(p) > 25: feat('LineString', [geo(*q) for q in LineString(p).simplify(3).coords], k='courbe', m=int(h % 250 == 0), h=h)
for o in objets:
    if o['t'] == 'road' and len(o['p']) > 3: feat('LineString', [geo(*q) for q in pts(o['p'])], k='route', m=int(o['k'] not in ('track', 'path', 'footway', 'service')))
    elif o['t'] == 'water' and len(o['p']) > 7: feat('Polygon', [[geo(*q) for q in (lambda p: p + p[:1])(pts(o['p']))]], k='eau')
    elif o['t'] == 'stream': feat('LineString', [geo(*q) for q in pts(o['p'])], k='ruisseau')
    elif o['t'] == 'bld': feat('Polygon', [[geo(*q) for q in (lambda p: p + p[:1])(pts(o['p']))]], k='bati', h=o['h'])

J = lambda n, d: json.dump(d, open(os.path.join(root, 'data', n), 'w'), ensure_ascii=False, separators=(',', ':'))
J(f'{sid}.json', out); J(f'{sid}-fond.json', dict(type='FeatureCollection', features=fond))
np.rint(Z * 10).astype('<i2').tofile(os.path.join(root, 'data', f'{sid}-relief.bin'))
print(len(out['pistes']), 'pistes', len(out['remontees']), 'remontées', len(out['sommets']), 'sommets', len(fond), 'objets de fond', f'{Z.min():.0f}-{Z.max():.0f} m')
for p in out['pistes']: print(' ', p['nom'], p['couleur'], p['longueur'], p['pente'], p['penteMax'], len(p['variantes']))
