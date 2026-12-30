import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { preparerAnalyse, analyser, resumer, enCommun } from '../js/analyse.js';
import { construireGraphe, boucle } from '../js/itineraire.js';
import { distance } from '../js/geo.js';

const station = JSON.parse(fs.readFileSync(new URL('../data/isola-2000.json', import.meta.url))), prep = preparerAnalyse(station), g = construireGraphe(station);
const alt = (lon, lat) => { let b = Infinity, z = 0; for (const p of [...station.pistes, ...station.remontees]) for (const q of p.trace) { const d = (q[0] - lon) ** 2 + (q[1] - lat) ** 2; if (d < b) { b = d; z = q[2]; } } return z; };
const hasard = g => () => { g = (g * 1664525 + 1013904223) % 4294967296; return g / 4294967296; };

/** Journée simulée : suit les étapes, un point par `pas` s, erreur GPS lentement variable, vitesse connue, attente aux remontées. */
export function simuler(etapes, { graine = 1, bruit = 5, pas = 2, vitesse = 10, sansVitesse = false, virages = 0 } = {}) {
  const h = hasard(graine), pts = []; let t = Date.UTC(2026, 11, 31, 9), ex = 0, ey = 0;
  const point = (lon, lat, v) => { ex = ex * 0.9 + (h() - 0.5) * bruit; ey = ey * 0.9 + (h() - 0.5) * bruit; pts.push([t, lon + ex / 79955, lat + ey / 111117, sansVitesse ? null : v, 8]); t += pas * 1000; };
  for (const e of etapes) {
    if (e.genre === 'remontee') for (let k = 0; k < 60; k += pas) point(e.trace[0][0], e.trace[0][1], 0);
    let total = 0; const v = e.genre === 'remontee' ? (e.objet.type === 'Télésiège' ? 2.5 : 4) : vitesse; let reste = 0;
    for (let i = 1; i < e.trace.length; i++) { const a = e.trace[i - 1], b = e.trace[i], l = distance(a, b); const w = q => e.genre === 'piste' ? virages * Math.sin((total + q) / 14) : 0, ux = (b[0] - a[0]) * 79955 / (l || 1), uy = (b[1] - a[1]) * 111117 / (l || 1);
      for (; reste < l; reste += v * pas) point(a[0] + (b[0] - a[0]) * reste / l - uy * w(reste) / 79955, a[1] + (b[1] - a[1]) * reste / l + ux * w(reste) / 111117, v); reste -= l; total += l; }
  }
  return pts;
}

test('pistes et remontées d’une journée simulée sont retrouvées', () => {
  let vrais = 0, trouves = 0, faux = 0;
  for (const [i, [heures, niveau, bruit, virages]] of [[2, 'bleue', 4, 0], [4, 'rouge', 6, 8], [6, 'noire', 6, 14], [6, 'noire', 10, 18]].entries()) {
    const b = boucle(g, { pos: station.village }, heures * 3600, { niveau }), attendus = b.etapes.filter(e => e.objet && (e.genre === 'remontee' || e.d >= e.objet.longueur * 0.6 || e.d > 700)).map(e => e.id);
    const vus = analyser(prep, simuler(b.etapes, { graine: i + 3, bruit, virages }), alt).filter(p => p.compte).map(p => p.id), reste = vus.slice();
    for (const id of attendus) { vrais++; const k = reste.indexOf(id); if (k >= 0) { trouves++; reste.splice(k, 1); } else if (process.env.DETAIL) console.log('manqué', id, 'essai', i); }
    const tolere = new Set(b.etapes.filter(e => e.objet).map(e => e.id)); for (const id of reste) if (!tolere.has(id)) { faux++; if (process.env.DETAIL) console.log('inventé', id, 'essai', i); }
  }
  if (process.env.DETAIL) console.log({ vrais, trouves, faux });
  assert.ok(trouves / vrais >= 0.95, `${trouves}/${vrais}`); assert.ok(faux <= 1, 'inventés : ' + faux);
});
test('vitesses, distance et dénivelé sont justes', () => {
  const p = station.pistes.find(x => x.id === 'p-vallon'), pts = simuler([{ genre: 'piste', objet: p, trace: p.trace }], { vitesse: 12 }); pts[40][3] = 60;   // pointe GPS absurde
  const s = resumer(analyser(prep, pts, alt)); assert.equal(s.descentes, 1); assert.equal(s.pistes[0].id, 'p-vallon');
  assert.ok(Math.abs(s.vmax - 12) < 0.5, 'vmax ' + s.vmax); assert.ok(Math.abs(s.vmoy - 12) < 0.5); assert.ok(Math.abs(s.distance - p.longueur) < p.longueur * 0.08, s.distance + ' ' + p.longueur); assert.ok(Math.abs(s.denivele - (p.haut - p.bas)) < 25);
});
test('sans vitesse GPS, elle est calculée', () => {
  const p = station.pistes.find(x => x.id === 'p-avenue'), s = resumer(analyser(prep, simuler([{ genre: 'piste', objet: p, trace: p.trace }], { vitesse: 9, sansVitesse: true, bruit: 3 }), alt)); assert.ok(Math.abs(s.vmoy - 9) < 1.5, 'vmoy ' + s.vmoy);
});
test('deux descentes de la même piste comptent deux fois, une pause ne compte pas', () => {
  const p = station.pistes.find(x => x.id === 'p-louveteau'), r = station.remontees.find(x => x.id === 'r-combe-grosse'), e = { genre: 'piste', objet: p, trace: p.trace }, m = { genre: 'remontee', objet: r, trace: r.trace };
  const s = resumer(analyser(prep, simuler([m, e, m, e]), alt)); assert.equal(s.pistes.find(x => x.id === p.id).fois, 2); assert.equal(s.engins.find(x => x.id === r.id).fois, 2);
  const immobile = Array.from({ length: 300 }, (_, i) => [i * 5000 + 1e12, 7.159 + Math.sin(i) * 3e-5, 44.1865 + Math.cos(i * 1.7) * 3e-5, 0, 10]); assert.equal(resumer(analyser(prep, immobile, alt)).descentes, 0);
});
test('pistes en commun et faites ensemble', () => { assert.deepEqual(enCommun({ a: [100, 5000], b: [1] }, { a: [200, 9000], c: [3] }), [{ id: 'a', moi: 2, lui: 2, ensemble: 1 }]); });
