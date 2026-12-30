// Reconnaît les pistes et remontées empruntées à partir d'une trace GPS. Aucun accès au DOM : testable avec Node.
// Point de trace : [temps ms, longitude, latitude, vitesse m/s ou null, précision m].
import { distance } from './geo.js';

const R = 6371008.8 * Math.PI / 180, CASE = 0.001, PORTEE = 38;                  // degrés ; mètres
const COUPURE = 150e3, TROU = 12e3;                                             // ms sans point : nouvelle sortie ; intervalle ignoré dans les moyennes
const HORS = 4.5, CHANGER = 5, SORTIR = 2.5;                                    // coûts du plus court chemin entre hypothèses

/** Range les segments de chaque tracé dans une grille, pour ne comparer un point qu'à ses voisins. */
export function preparerAnalyse(station) {
  const lat = (station.emprise[1] + station.emprise[3]) / 2, kx = R * Math.cos(lat * Math.PI / 180), ky = R, grille = new Map(), traces = [];
  const ajouter = (objet, genre, points) => {
    const n = traces.push({ id: objet.id, objet, genre, longueur: 0 }) - 1; let le = 0;
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], l = distance(points[i - 1], points[i]), s = { n, ax, ay, bx, by, le, l };
      le += l;
      const mx = PORTEE / kx, my = PORTEE / ky;
      for (let x = Math.floor((Math.min(ax, bx) - mx) / CASE); x <= Math.floor((Math.max(ax, bx) + mx) / CASE); x++)
        for (let y = Math.floor((Math.min(ay, by) - my) / CASE); y <= Math.floor((Math.max(ay, by) + my) / CASE); y++) { const k = x * 1e6 + y; (grille.get(k) ?? grille.set(k, []).get(k)).push(s); }
    }
    traces[n].longueur = le;
  };
  for (const p of station.pistes) { ajouter(p, 'piste', p.trace); p.variantes.forEach(v => ajouter(p, 'piste', v)); }
  for (const r of station.remontees) ajouter(r, 'remontee', r.trace);
  return { traces, voisins(lon, la) {
    const best = new Map();
    for (const s of grille.get(Math.floor(lon / CASE) * 1e6 + Math.floor(la / CASE)) ?? []) {
      const px = (s.ax - lon) * kx, py = (s.ay - la) * ky, dx = (s.bx - s.ax) * kx, dy = (s.by - s.ay) * ky, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(px * dx + py * dy) / l2)) : 0, d = Math.hypot(px + t * dx, py + t * dy);
      if (d < PORTEE && d < (best.get(s.n)?.d ?? Infinity)) best.set(s.n, { n: s.n, d, le: s.le + t * s.l });
    }
    return [...best.values()];
  } };
}

/** Suite d'hypothèses la plus vraisemblable (Viterbi) : distance au tracé, sens de progression, peu de changements. */
function hypotheses(prep, pts) {
  const cols = []; let avant = null;
  for (let i = 0; i < pts.length; i++) {
    const [, lon, la, v, acc] = pts[i], sigma = Math.max(8, Math.min(20, (acc ?? 10) * 0.8));
    const etats = [{ n: -1, c: HORS }, ...prep.voisins(lon, la).map(h => ({ ...h, c: Math.min(9, (h.d / sigma) ** 2 / 2) + (prep.traces[h.n].genre === 'remontee' && v > 8.5 ? 3 : 0) }))];
    const bouge = i ? distance([pts[i - 1][1], pts[i - 1][2]], [lon, la]) : 0;
    for (const e of etats) {
      e.t = avant ? Infinity : e.c; e.p = -1;
      if (avant) for (let j = 0; j < avant.length; j++) {
        const a = avant[j]; let k;
        if (a.n === e.n) { k = 0; if (e.n >= 0 && bouge > 3) { const pas = e.le - a.le; k = pas < -0.3 * bouge ? 3 : pas < 0.3 * bouge ? 1 : 0; } }
        else if (a.n >= 0 && e.n >= 0) k = prep.traces[a.n].id === prep.traces[e.n].id ? 0.5 : CHANGER;
        else k = SORTIR;
        if (a.t + k + e.c < e.t) { e.t = a.t + k + e.c; e.p = j; }
      }
    }
    cols.push(etats); avant = etats;
  }
  const r = new Array(pts.length); let j = avant.reduce((m, e, i) => e.t < avant[m].t ? i : m, 0);
  for (let i = pts.length - 1; i >= 0; i--) { r[i] = cols[i][j]; j = r[i].p; }
  return r;
}

/** Vitesse en m/s à chaque point : celle du GPS si elle existe, sinon calculée. */
function vitesses(pts) {
  const v = pts.map((p, i) => { if (p[3] != null) return p[3]; if (!i) return 0; const dt = (p[0] - pts[i - 1][0]) / 1000; return dt > 0 && dt < 12 ? distance([pts[i - 1][1], pts[i - 1][2]], [p[1], p[2]]) / dt : 0; });
  return v.map((x, i) => { const w = [v[i - 1] ?? x, x, v[i + 1] ?? x].sort((a, b) => a - b); return Math.min(w[1], 40); });   // médiane de 3 : efface les pointes isolées
}

/**
 * Passages reconnus, dans l'ordre : { id, genre, debut, fin, d (m), part (0 à 1), compte, denivele, vmax, vmoy (m/s, hors arrêts) }.
 * `compte` : piste faite au moins à moitié (ou sur 600 m), remontée prise au moins à moitié.
 */
export function analyser(prep, trace, altitude) {
  const r = [], morceaux = []; let m = [];
  for (const p of trace) { if (p[4] > 45) continue; if (m.length && p[0] - m.at(-1)[0] > COUPURE) { morceaux.push(m); m = []; } if (!m.length || p[0] > m.at(-1)[0]) m.push(p); }
  if (m.length) morceaux.push(m);
  for (const pts of morceaux) {
    if (pts.length < 5) continue;
    const h = hypotheses(prep, pts), v = vitesses(pts), suites = [];
    h.forEach((e, i) => { const id = e.n < 0 ? null : prep.traces[e.n].id, d = suites.at(-1); if (d && d.id === id) d.b = i; else suites.push({ id, n: e.n, a: i, b: i }); });
    const nets = [];
    for (const s of suites) {                                                   // recolle un même tracé coupé par une brève hésitation
      if (s.id == null) continue;
      const d = nets.findLast(x => x.id === s.id);
      if (d && pts[s.a][0] - pts[d.b][0] < 60e3 && nets.slice(nets.indexOf(d) + 1).every(x => x.b - x.a < 8) && h[s.a].le > h[d.b].le - 60) { nets.splice(nets.indexOf(d) + 1); d.b = s.b; } else nets.push({ ...s });
    }
    for (const s of nets) {
      const T = prep.traces[s.n], par = new Map(); let mouv = 0, dm = 0, vmax = 0;
      for (let i = s.a; i <= s.b; i++) {
        const e = h[i]; if (e.n >= 0 && prep.traces[e.n].id === s.id) { const x = par.get(e.n) ?? par.set(e.n, [e.le, e.le]).get(e.n); x[0] = Math.min(x[0], e.le); x[1] = Math.max(x[1], e.le); }
        if (i > s.a) { const dt = pts[i][0] - pts[i - 1][0]; if (dt <= TROU && v[i] > 0.8) { mouv += dt / 1000; dm += v[i] * dt / 1000; } }
        if (i > s.a) vmax = Math.max(vmax, Math.min(v[i], v[i - 1]));            // tenue sur deux points de suite
      }
      const d = Math.min(T.objet.longueur, [...par.values()].reduce((a, x) => a + x[1] - x[0], 0)), part = d / T.objet.longueur;
      if (d < 80 && part < 0.5) continue;
      const alt = i => altitude(pts[i][1], pts[i][2]);
      r.push({ id: s.id, genre: T.genre, debut: pts[s.a][0], fin: pts[s.b][0], d: Math.round(d), part, compte: part >= 0.5 || (T.genre === 'piste' && d >= 600), denivele: Math.max(0, Math.round((alt(s.a) - alt(s.b)) * (T.genre === 'piste' ? 1 : -1))), vmax, vmoy: mouv ? dm / mouv : 0, mouv });
    }
  }
  return r;
}

/** Totaux d'une liste de passages. */
export function resumer(passages) {
  const P = passages.filter(p => p.genre === 'piste'), L = passages.filter(p => p.genre === 'remontee'), S = (l, f) => l.reduce((a, x) => a + f(x), 0), mouv = S(P, p => p.mouv);
  const grouper = l => { const g = new Map(); for (const p of l) { const x = g.get(p.id) ?? g.set(p.id, { id: p.id, fois: 0, d: 0, mouv: 0, vd: 0, vmax: 0, passages: [] }).get(p.id); x.fois += p.compte ? 1 : 0; x.d += p.d; x.mouv += p.mouv; x.vd += p.vmoy * p.mouv; x.vmax = Math.max(x.vmax, p.vmax); if (p.compte) x.passages.push(p); } return [...g.values()].map(x => ({ ...x, vmoy: x.mouv ? x.vd / x.mouv : 0 })).filter(x => x.fois).sort((a, b) => b.fois - a.fois || b.d - a.d); };
  return { descentes: S(P, p => p.compte ? 1 : 0), distance: S(P, p => p.d), denivele: S(P, p => p.denivele), vmax: Math.max(0, ...P.map(p => p.vmax)), vmoy: mouv ? S(P, p => p.vmoy * p.mouv) / mouv : 0,
    tempsSki: S(P, p => p.fin - p.debut) / 1000, tempsRemontee: S(L, p => p.fin - p.debut) / 1000, remontees: S(L, p => p.compte ? 1 : 0), pistes: grouper(P), engins: grouper(L) };
}

/** Pistes faites par les deux, et passages sur la même piste à moins de 3 minutes d'écart. `moi`, `lui` : { idPiste: [secondes de départ] }. */
export function enCommun(moi, lui) {
  return Object.keys(moi).filter(id => lui[id]?.length).map(id => { const reste = lui[id].slice(); let ensemble = 0; for (const t of moi[id]) { const i = reste.findIndex(x => Math.abs(x - t) <= 180); if (i >= 0) { ensemble++; reste.splice(i, 1); } } return { id, moi: moi[id].length, lui: lui[id].length, ensemble }; }).sort((a, b) => b.ensemble - a.ensemble || Math.min(b.moi, b.lui) - Math.min(a.moi, a.lui));
}
