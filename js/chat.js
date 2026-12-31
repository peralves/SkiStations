// Conversation du groupe. Les relais ne conservent rien : chaque téléphone garde les messages et renvoie aux autres ceux qu'ils ont manqués.
// Sans accès au DOM ni au réseau : testable avec Node.
// Message : { i: identifiant, a: auteur, n: prénom, t: heure, x: texte, p?: [lon, lat], e?: confirmé par un relais, r?: { id: prénom } qui l'ont reçu, l?: lu }
const MAX = 300, DUREE = 8 * 86400e3, LOT = 30;
export const LONGUEUR_MAX = 500;
const nombre = x => typeof x === 'number' && Number.isFinite(x), IDENT = /^[\w-]{6,24}$/;
const texte = (s, max) => [...String(s ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim()].slice(0, max).join('');

/** Nettoie un message venu d'un autre téléphone ; null s'il est inutilisable. */
export function nettoyer(m, maintenant = Date.now()) {
  if (!m || !IDENT.test(m.i) || !IDENT.test(m.a) || !nombre(m.t) || m.t < maintenant - DUREE) return null;
  const x = texte(m.x, LONGUEUR_MAX), p = Array.isArray(m.p) && m.p.length === 2 && m.p.every(nombre) && Math.abs(m.p[0]) <= 180 && Math.abs(m.p[1]) <= 90 ? m.p : null;
  return x || p ? { i: m.i, a: m.a, n: texte(m.n, 14) || 'Sans nom', t: Math.min(m.t, maintenant), x, ...(p && { p }) } : null;
}
const public_ = ({ i, a, n, t, x, p }) => ({ i, a, n, t, x, ...(p && { p }) });

export class Salon {
  /** `publier(c)` envoie au groupe ; `change({ neufs })` prévient l'écran ; `plusTard(f, ms)` remplaçable pour les tests. */
  constructor({ moi, nom, messages = [], publier, change = () => { }, plusTard = (f, ms) => setTimeout(f, ms), hasard = Math.random }) {
    Object.assign(this, { moi, nom, publier, change, plusTard, hasard }); this.liste = messages.filter(m => m.t > Date.now() - DUREE); this.par = new Map(this.liste.map(m => [m.i, m])); this.reponses = new Map(); this.accuses = new Set();
  }
  ranger() { this.liste.sort((a, b) => a.t - b.t || (a.i < b.i ? -1 : 1)); for (const m of this.liste.splice(0, Math.max(0, this.liste.length - MAX))) this.par.delete(m.i); }
  get nonLus() { return this.liste.filter(m => m.a !== this.moi && !m.l).length; }
  toutLu() { const n = this.nonLus; for (const m of this.liste) if (m.a !== this.moi) m.l = 1; if (n) this.change({ neufs: [] }); }

  envoyer(x, p = null, id = null) {
    x = texte(x, LONGUEUR_MAX); if (!x && !p) return null;
    const dernier = this.liste.at(-1)?.t ?? 0, m = { i: id ?? identifiant(), a: this.moi, n: this.nom, t: Math.max(Date.now(), Math.min(dernier + 1, Date.now() + 1000)), x, ...(p && { p }) };
    this.liste.push(m); this.par.set(m.i, m); this.ranger(); this.publier({ m: [public_(m)] }); this.change({ neufs: [] }); return m;
  }
  /** À appeler à la connexion : dit ce qu'on a, pour recevoir le reste, puis renvoie ce qui attend. */
  arriver() { this.publier({ s: this.liste.slice(-MAX).map(m => m.i) }); this.relancer(); }
  relancer() { const l = this.liste.filter(m => m.a === this.moi && !m.e); for (let k = 0; k < l.length; k += LOT) this.publier({ m: l.slice(k, k + LOT).map(public_) }); }

  recevoir(c, de, nom) {
    if (!c || typeof c !== 'object' || !IDENT.test(de)) return;
    const neufs = []; let bouge = false;
    if (Array.isArray(c.m)) for (const brut of c.m.slice(0, LOT)) {
      const m = nettoyer(brut); if (!m) continue; const connu = this.par.get(m.i);
      if (connu) { if (connu.a === this.moi && !connu.e) { connu.e = 1; bouge = true; } continue; }                    // écho de mon message : un relais l'a bien
      if (m.a === this.moi) m.e = 1; else { neufs.push(m); this.accuses.add(m.i); }
      this.liste.push(m); this.par.set(m.i, m); bouge = true;
    }
    if (de !== this.moi) {
      const recus = [...(Array.isArray(c.r) ? c.r : []), ...(Array.isArray(c.s) ? c.s : [])].slice(0, MAX * 2);
      for (const i of recus) { const m = this.par.get(i); if (m?.a === this.moi && !m.r?.[de]) { (m.r ??= {})[de] = texte(nom, 14) || 'Sans nom'; m.e = 1; bouge = true; } }
      if (Array.isArray(c.s)) this.comparer(new Set(c.s), de);
    }
    if (neufs.length) this.plusTard(() => { if (!this.accuses.size) return; const r = [...this.accuses]; this.accuses.clear(); this.publier({ r }); }, 300);
    if (bouge) { this.ranger(); this.change({ neufs }); }
  }
  /** Un ami dit ce qu'il a : on lui renvoie ce qui lui manque, sauf si un autre l'a déjà fait entre-temps. */
  comparer(siens, de) {
    if (Date.now() - (this.reponses.get(de) ?? 0) < 3000) return; this.reponses.set(de, Date.now());                  // même demande reçue par l'autre relais
    const manque = this.liste.filter(m => !siens.has(m.i)).map(m => m.i), vusPasser = this.passes = new Set();
    if (manque.length) this.plusTard(() => { const l = manque.filter(i => !vusPasser.has(i)).map(i => this.par.get(i)).filter(Boolean); for (let k = 0; k < l.length; k += LOT) this.publier({ m: l.slice(k, k + LOT).map(public_) }); }, 200 + this.hasard() * 1300);
    if ([...siens].some(i => IDENT.test(i) && !this.par.has(i)) && Date.now() - (this.demande ?? 0) > 8000) { this.demande = Date.now(); this.plusTard(() => this.publier({ s: this.liste.map(m => m.i) }), 400); }   // et inversement
  }
  /** Note les messages déjà renvoyés par quelqu'un, pour ne pas les renvoyer aussi. */
  entendu(c, de) { if (de !== this.moi && Array.isArray(c?.m)) for (const m of c.m) this.passes?.add(m?.i); }
}
export function identifiant() { return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(9)))).replace(/\+/g, '-').replace(/\//g, '_'); }
