// Trace GPS de chaque journée, gardée dans le téléphone (IndexedDB). Rien n'est envoyé.
let base = null, tampon = [], jourTampon = '', dernier = null, envoi = 0;
const ouvrir = () => base ??= new Promise((ok, ko) => { const r = indexedDB.open('skistations', 1); r.onupgradeneeded = () => r.result.createObjectStore('blocs', { autoIncrement: true }).createIndex('jour', 'jour'); r.onsuccess = () => ok(r.result); r.onerror = () => { base = null; ko(r.error); }; });
const fini = t => new Promise((ok, ko) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => ko(t.error); });
const rep = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });

export const jourDe = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export async function vider() {
  if (!tampon.length) return;
  const p = tampon, jour = jourTampon; tampon = []; envoi = Date.now();
  try { const t = (await ouvrir()).transaction('blocs', 'readwrite'); t.objectStore('blocs').add({ jour, p }); await fini(t); }
  catch (e) { if (jour === jourTampon || !tampon.length) { tampon = p.concat(tampon); jourTampon = jour; } throw e; }
}
/** Ajoute un point : [temps, longitude, latitude, vitesse, précision]. Au plus un toutes les 2 s, 15 s à l'arrêt. */
export function noter(pt) {
  const loin = !dernier || Math.hypot((pt[1] - dernier[1]) * 79955, (pt[2] - dernier[2]) * 111117) > 4, dt = dernier ? pt[0] - dernier[0] : Infinity;
  if (dt < 1900 || (!loin && dt < 15000)) return false;
  const j = jourDe(pt[0]); if (tampon.length && j !== jourTampon) vider().catch(() => { });
  jourTampon = j; tampon.push(pt); dernier = pt;
  if (tampon.length >= 15 || Date.now() - envoi > 30e3) vider().catch(() => { });
  return true;
}
export async function lireJour(jour) {
  const l = await rep((await ouvrir()).transaction('blocs').objectStore('blocs').index('jour').getAll(jour));
  return l.flatMap(b => b.p).concat(jour === jourTampon ? tampon : []).sort((a, b) => a[0] - b[0]);
}
export async function jours() {
  const s = new Set(tampon.length ? [jourTampon] : []), i = (await ouvrir()).transaction('blocs').objectStore('blocs').index('jour');
  await new Promise((ok, ko) => { const r = i.openKeyCursor(null, 'nextunique'); r.onsuccess = () => { if (!r.result) return ok(); s.add(r.result.key); r.result.continue(); }; r.onerror = () => ko(r.error); });
  return [...s].sort();
}
export async function supprimer(liste) {
  if (liste.includes(jourTampon)) { tampon = []; dernier = null; }
  const t = (await ouvrir()).transaction('blocs', 'readwrite'), i = t.objectStore('blocs').index('jour');
  for (const j of liste) { const r = i.openCursor(IDBKeyRange.only(j)); r.onsuccess = () => { if (r.result) { r.result.delete(); r.result.continue(); } }; }
  await fini(t);
}
