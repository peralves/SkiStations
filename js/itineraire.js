// Graphe du domaine et calcul d'itinéraires (Dijkstra). Aucun accès au DOM : testable avec Node.
import { distance } from './geo.js';

export const NIVEAUX = ['verte', 'bleue', 'rouge', 'noire'];
const VITESSE = { verte: 4.5, bleue: 5.5, rouge: 5, noire: 4 };                 // m/s, pauses comprises
const MARCHE = 0.9, CHANGEMENT = 15;                                            // m/s ; secondes à chaque changement de tracé
const MONTEE = { Télésiège: 2.3, Télécabine: 5, Téléski: 2.8, Tapis: 0.7, Funiculaire: 3, Téléphérique: 7 };
const ATTENTE = { Télésiège: 180, Télécabine: 240, Téléski: 90, Tapis: 60, Funiculaire: 120, Téléphérique: 300 };

export const dureeRemontee = r => ATTENTE[r.type] + r.longueur / (r.rapide ? 5 : MONTEE[r.type]);
export const dureePiste = (p, m = p.longueur) => m / VITESSE[p.couleur];

class Tas {                                                                     // file de priorité
  a = [];
  push(k, v) { const a = this.a; let i = a.push([k, v]) - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, r = a[0], f = a.pop();
    if (a.length) { a[0] = f; for (let i = 0; ;) { let m = i, g = 2 * i + 1; if (g < a.length && a[g][0] < a[m][0]) m = g; if (++g < a.length && a[g][0] < a[m][0]) m = g; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return r;
  }
}

export function construireGraphe(station) {
  const noeuds = [], arcs = [], lignes = [], acces = {};
  const noeud = (pos, ligne) => { arcs.push([]); return noeuds.push({ pos, ligne }) - 1; };
  const arc = (de, vers, s, via) => arcs[de].push({ vers, s, via });

  const ajouter = (id, trace, couleur, objet) => {
    const l = lignes.length, ids = trace.map(p => noeud(p, l));
    lignes.push({ id, ids, objet, couleur });
    for (let i = 1; i < ids.length; i++) {
      const a = trace[i - 1], b = trace[i], d = distance(a, b), via = { genre: 'piste', id, couleur, d, objet };
      arc(ids[i - 1], ids[i], d / VITESSE[couleur], via);
      if (!objet && Math.abs(a[2] - b[2]) < d * 0.05) arc(ids[i], ids[i - 1], d / 2, via);   // liaison presque plate : les deux sens
    }
    return ids;
  };
  for (const p of station.pistes) {
    const ids = ajouter(p.id, p.trace, p.couleur, p);
    acces[p.id] = { haut: ids[0], bas: ids.at(-1) };
    p.variantes.forEach(v => ajouter(p.id, v, p.couleur, p));
  }
  station.liaisons.forEach((l, i) => ajouter('liaison-' + i, l.trace, l.couleur, null));

  // passages d'un tracé à l'autre, là où ils se touchent
  const cases = new Map(), cle = (x, y) => x + ',' + y, C = 0.0011;
  const caseDe = p => [Math.floor(p[0] / C / 1.4), Math.floor(p[1] / C)];
  noeuds.forEach((n, i) => { const k = cle(...caseDe(n.pos)); (cases.get(k) ?? cases.set(k, []).get(k)).push(i); });
  const voisins = (pos, rayon) => {
    const [cx, cy] = caseDe(pos), r = [];
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const j of cases.get(cle(x, y)) ?? []) { const d = distance(pos, noeuds[j].pos); if (d <= rayon) r.push([j, d]); }
    return r.sort((a, b) => a[1] - b[1]);
  };
  const passage = { genre: 'passage' }, monte = (a, b) => noeuds[b].pos[2] - noeuds[a].pos[2];
  const nbPistes = noeuds.length;
  for (let i = 0; i < nbPistes; i++) {
    const n = noeuds[i], fin = lignes[n.ligne].ids.at(-1) === i, faits = new Set([n.ligne]);
    for (const [j, d] of voisins(n.pos, fin ? 80 : 25)) {
      const l = noeuds[j].ligne;
      if (faits.has(l) || monte(i, j) > (d > 25 ? 3 : 5)) continue;
      faits.add(l); arc(i, j, CHANGEMENT + d / MARCHE, passage);
    }
  }
  for (const r of station.remontees) {
    const bas = noeud(r.trace[0], -1), haut = noeud(r.trace.at(-1), -1);
    acces[r.id] = { bas, haut };
    arc(bas, haut, dureeRemontee(r), { genre: 'remontee', id: r.id, objet: r, d: r.longueur });
    const versBas = new Set(), deHaut = new Set();
    for (const [i, d] of voisins(noeuds[bas].pos, 100)) if (monte(i, bas) < 8) { arc(i, bas, d / MARCHE, passage); versBas.add(i); }
    for (const [i, d] of voisins(noeuds[haut].pos, 100)) if (monte(haut, i) < 6 && !deHaut.has(noeuds[i].ligne)) { arc(haut, i, CHANGEMENT + d / MARCHE, passage); deHaut.add(noeuds[i].ligne); }
  }
  // le départ exact de chaque piste, depuis tout ce qui passe à côté
  for (const p of station.pistes) {
    const h = acces[p.id].haut, pos = noeuds[h].pos;
    for (const [i, d] of voisins(pos, 60)) if (noeuds[i].ligne !== noeuds[h].ligne && monte(i, h) < 6) arc(i, h, CHANGEMENT + d / MARCHE, passage);
    for (const r of station.remontees) { const i = acces[r.id].haut, d = distance(noeuds[i].pos, pos); if (d < 140 && monte(i, h) < 6) arc(i, h, CHANGEMENT + d / MARCHE, passage); }
  }
  // d'une remontée à l'autre à pied, au pied des pistes
  const gares = station.remontees.flatMap(r => [acces[r.id].bas, acces[r.id].haut]);
  for (const a of gares) for (const r of station.remontees) { const b = acces[r.id].bas, d = distance(noeuds[a].pos, noeuds[b].pos); if (a !== b && d < 160 && Math.abs(monte(a, b)) < 12) arc(a, b, CHANGEMENT + d / MARCHE, passage); }
  for (const r of station.remontees) if (r.type === 'Funiculaire') arc(acces[r.id].haut, acces[r.id].bas, dureeRemontee(r), { genre: 'remontee', id: r.id, objet: r, d: r.longueur });
  // bas de piste isolé (arrivée dans le village) : on rejoint la suite à pied
  for (const p of station.pistes) {
    const b = acces[p.id].bas;
    if (arcs[b].length) continue;
    noeuds.forEach((n, i) => { const d = distance(noeuds[b].pos, n.pos); if (d < 300 && n.ligne !== noeuds[b].ligne && monte(b, i) < 12) arc(b, i, CHANGEMENT + d / MARCHE, passage); });
  }

  return { noeuds, arcs, acces, station };
}

const permis = (via, o) => {
  if (via.genre === 'piste') return NIVEAUX.indexOf(via.couleur) <= NIVEAUX.indexOf(o.niveau ?? 'noire') && !o.fermes?.has(via.id);
  if (via.genre === 'remontee') return !(o.sansTeleski && via.objet.type === 'Téléski') && !o.fermes?.has(via.id);
  return true;
};

/** Nœuds où l'on peut rejoindre le domaine à pied depuis une position, avec la durée en secondes. */
export function rejoindre(g, pos, rayon = 450) {
  const parLigne = new Map();                                                   // le point le plus proche de chaque tracé suffit
  g.noeuds.forEach((n, i) => {
    const d = distance(pos, n.pos), k = n.ligne < 0 ? 'gare' + i : n.ligne;
    if (d <= rayon && d < (parLigne.get(k)?.[1] ?? Infinity)) parLigne.set(k, [i, d]);
  });
  return [...parLigne.values()].map(([i, d]) => [i, d / MARCHE]);
}

/** Plus court chemin en temps depuis une liste [nœud, secondes]. */
export function parcourir(g, depart, options = {}) {
  const t = new Float64Array(g.noeuds.length).fill(Infinity), avant = new Array(g.noeuds.length), tas = new Tas();
  for (const [i, s] of depart) if (s < t[i]) { t[i] = s; tas.push(s, i); }
  while (tas.a.length) {
    const [s, i] = tas.pop();
    if (s > t[i]) continue;
    for (const a of g.arcs[i]) if (permis(a.via, options) && s + a.s < t[a.vers]) { t[a.vers] = s + a.s; avant[a.vers] = { de: i, via: a.via }; tas.push(s + a.s, a.vers); }
  }
  return { t, avant };
}

/** Étapes lisibles : une par piste ou remontée, les passages courts sont absorbés. */
export function etapes(g, res, fin) {
  const suite = [];
  for (let i = fin; res.avant[i]; i = res.avant[i].de) suite.push({ ...res.avant[i], vers: i });
  suite.reverse();
  const r = [];
  for (const { de, vers, via } of suite) {
    if (via.genre === 'passage') continue;
    const der = r.at(-1), a = g.noeuds[de].pos, b = g.noeuds[vers].pos;
    if (via.genre === 'piste' && der?.genre === 'piste' && der.id === via.id) { der.trace.push(b); der.d += via.d; }
    else r.push({ genre: via.genre, id: via.id, objet: via.objet, couleur: via.couleur, d: via.d, trace: via.genre === 'remontee' ? via.objet.trace.slice() : [a, b] });
  }
  return fusionner(r.filter(e => e.genre === 'remontee' || e.d >= 100));
}
function fusionner(r) {
  const o = [];
  for (const e of r) { const d = o.at(-1); if (d && e.genre === 'piste' && d.genre === 'piste' && d.id === e.id) { d.trace.push(...e.trace); d.d += e.d; } else o.push(e); }
  return o.map(e => ({ ...e, s: e.genre === 'remontee' ? dureeRemontee(e.objet) : e.d / VITESSE[e.couleur], denivele: Math.round(e.trace.at(-1)[2] - e.trace[0][2]) }));
}
const etapePiste = p => ({ genre: 'piste', id: p.id, objet: p, couleur: p.couleur, d: p.longueur, trace: p.trace.slice(), s: dureePiste(p), denivele: p.bas - p.haut });

const resumer = (liste, s) => ({
  etapes: liste, s,
  descente: -liste.filter(e => e.genre === 'piste').reduce((a, e) => a + e.denivele, 0),
  distance: liste.filter(e => e.genre === 'piste').reduce((a, e) => a + e.d, 0),
  remontees: liste.filter(e => e.genre === 'remontee').length,
});

const depuis = (g, lieu) => lieu.id && g.acces[lieu.id] ? [[lieu.id[0] === 'p' ? g.acces[lieu.id].bas : g.acces[lieu.id].haut, 0]] : rejoindre(g, lieu.pos);

/** Itinéraire de `de` à `vers` ({ id } d'une piste ou remontée, ou { pos }). Renvoie null si aucun chemin. */
export function itineraire(g, de, vers, options = {}) {
  const res = parcourir(g, depuis(g, de), options);
  const but = vers.id && g.acces[vers.id];
  const piste = but && g.station.pistes.find(p => p.id === vers.id);
  if (piste && !permis({ genre: 'piste', id: piste.id, couleur: piste.couleur }, options)) return null;
  const fins = piste ? [[but.haut, 0]] : but ? [[but.bas, 0]] : rejoindre(g, vers.pos);
  let fin = -1, s = Infinity;
  for (const [i, m] of fins) if (res.t[i] + m < s) { s = res.t[i] + m; fin = i; }
  if (fin < 0) return null;
  let liste = etapes(g, res, fin);
  if (piste) { liste = fusionner([...liste, etapePiste(piste)]); s += dureePiste(piste); }
  return resumer(liste, s);
}

/** Boucle qui enchaîne le plus de pistes différentes possible et revient au départ dans le temps donné (secondes). */
export function boucle(g, lieu, budget, options = {}, faites = new Set()) {
  const retour = new Map(rejoindre(g, lieu.pos)), vues = new Set(faites);
  const rentrer = res => { let m = Infinity, f = -1; for (const [i, s] of retour) if (res.t[i] + s < m) { m = res.t[i] + s; f = i; } return [m, f]; };
  let res = parcourir(g, [...retour], options), total = 0, liste = [], fin = null;
  for (let n = 0; n < 60; n++) {
    const choix = g.station.pistes
      .filter(p => !vues.has(p.id) && permis({ genre: 'piste', id: p.id, couleur: p.couleur }, options) && res.t[g.acces[p.id].haut] < Infinity)
      .map(p => { const s = res.t[g.acces[p.id].haut] + dureePiste(p); return { p, s, note: p.longueur / s }; })
      .sort((a, b) => b.note - a.note);
    let pris = null;
    for (const c of choix) {
      if (total + c.s > budget) continue;
      const suite = parcourir(g, [[g.acces[c.p.id].bas, 0]], options), [r, f] = rentrer(suite);
      if (total + c.s + r <= budget) { pris = { ...c, suite, r, f }; break; }
    }
    if (!pris) break;
    const neuf = [...etapes(g, res, g.acces[pris.p.id].haut), etapePiste(pris.p)];
    neuf.forEach(e => { if (e.genre === 'piste' && e.objet && e.d > e.objet.longueur * 0.7) vues.add(e.id); });
    liste.push(...neuf); total += pris.s; res = pris.suite; fin = pris;
  }
  if (!fin) return null;
  return resumer(fusionner([...liste, ...etapes(g, res, fin.f)]), total + fin.r);
}
