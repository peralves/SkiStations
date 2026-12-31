// Positions partagées entre amis, sans compte ni serveur à soi.
// Chaque message est chiffré (AES-GCM) avec la clé contenue dans le lien du groupe, puis envoyé par des relais MQTT publics.
// La clé est dans la partie « # » du lien : elle n'est jamais transmise à un serveur. Rien n'est conservé par les relais (pas de message « retained »).
const RELAIS = globalThis.SKI_RELAIS ?? ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const enc = new TextEncoder(), dec = new TextDecoder();

const b64 = o => btoa(String.fromCharCode(...o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const nouvelleCle = () => b64(crypto.getRandomValues(new Uint8Array(16)));
export const nettoyerNom = (s, max = 24) => [...String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, '').trim()].slice(0, max).join('');
/** Lien d'invitation : la clé (128 bits tirés au hasard) sépare les groupes, le nom ne sert qu'à l'affichage. */
export const creerLien = (base, cle, titre) => `${base}#amis=${cle}${titre ? '&nom=' + encodeURIComponent(titre) : ''}`;
/** Lit un lien d'invitation : { cle, titre }, ou null. */
export function lireLien(texte) {
  const m = texte?.match(/#amis=([\w-]{22})(?![\w-])(?:&nom=([^&#\s]*))?/);
  if (!m) return null;
  let titre = ''; try { titre = nettoyerNom(decodeURIComponent(m[2] ?? '')); } catch { /* nom abîmé : on garde la clé */ }
  return { cle: m[1], titre: titre || 'Groupe d’amis' };
}

export async function creerCoffre(cle) {
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s + ':' + cle)));
  const secret = await crypto.subtle.importKey('raw', await h('chiffrement'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    sujet: 'skistations/1/' + b64(await h('sujet')),
    async fermer(objet) { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, secret, enc.encode(JSON.stringify(objet)))), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return o; },
    async ouvrir(o) { return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: o.slice(0, 12) }, secret, o.slice(12)))); },
  };
}

/* ---------- MQTT 3.1.1 réduit au nécessaire (QoS 0) ---------- */
const chaine = s => { const o = enc.encode(s); return [o.length >> 8, o.length & 255, ...o]; };
export function paquet(type, corps) { const l = []; let n = corps.length; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; l.push(b); } while (n); return new Uint8Array([type, ...l, ...corps]); }
/** Découpe les octets reçus en paquets complets : [[{ type, corps }], reste]. */
export function decouper(o) {
  const r = []; let i = 0;
  while (i + 1 < o.length) {
    let n = 0, m = 1, j = i + 1, b;
    do { if (j >= o.length) return [r, o.slice(i)]; b = o[j++]; n += (b & 127) * m; m *= 128; } while (b & 128 && m <= 128 ** 3);
    if (j + n > o.length) break;
    r.push({ type: o[i], corps: o.slice(j, j + n) }); i = j + n;
  }
  return [r, o.slice(i)];
}

class Relais {
  constructor(url, sujet, recu, change) { Object.assign(this, { url, sujet, recu, change, pret: false, fini: false, essais: 0 }); this.ouvrir(); }
  ouvrir() {
    if (this.fini) return;
    clearTimeout(this.plusTard);
    let ws; try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { return this.perdu(ws); }
    ws.binaryType = 'arraybuffer'; let reste = new Uint8Array();
    ws.onopen = () => ws.send(paquet(0x10, [...chaine('MQTT'), 4, 2, 0, 60, ...chaine('ski' + b64(crypto.getRandomValues(new Uint8Array(9))))]));
    ws.onmessage = e => {
      const n = new Uint8Array(e.data), t = new Uint8Array(reste.length + n.length); t.set(reste); t.set(n, reste.length);
      let l; [l, reste] = decouper(t);
      for (const { type, corps } of l) {
        if (type === 0x20) { if (corps[1]) { ws.close(); return; } ws.send(paquet(0x82, [0, 1, ...chaine(this.sujet), 0])); }
        else if (type === 0x90) { this.pret = true; this.essais = 0; this.change(true); this.ping = setInterval(() => ws.readyState === 1 && ws.send(new Uint8Array([0xc0, 0])), 30000); }
        else if (type >> 4 === 3) this.recu(corps.slice(2 + (corps[0] << 8 | corps[1])));
      }
    };
    ws.onclose = () => this.perdu(ws);
  }
  perdu(ws) {
    if (ws !== this.ws) return;
    clearInterval(this.ping); const avant = this.pret; this.pret = false; if (avant) this.change(false);
    if (!this.fini) this.plusTard = setTimeout(() => this.ouvrir(), Math.min(60000, 2000 * 2 ** this.essais++));
  }
  publier(o) { if (this.pret && this.ws.readyState === 1) { this.ws.send(paquet(0x30, [...chaine(this.sujet), ...o])); return true; } return false; }
  fermer() { this.fini = true; clearTimeout(this.plusTard); clearInterval(this.ping); try { this.ws?.close(); } catch { /* déjà fermé */ } }
}

const nombre = x => typeof x === 'number' && Number.isFinite(x);
/** Vérifie et nettoie un message reçu ; null s'il est inutilisable. */
export function lireMessage(m, moi, maintenant = Date.now()) {
  if (!m || typeof m.i !== 'string' || m.i === moi || m.i.length > 24 || !nombre(m.t) || m.t > maintenant + 10 * 60e3) return null;
  const pos = Array.isArray(m.p) && m.p.length === 2 && m.p.every(nombre) && Math.abs(m.p[0]) <= 180 && Math.abs(m.p[1]) <= 90 ? m.p : null;
  const vu = nombre(m.e) && m.e >= m.t && m.e <= maintenant + 10 * 60e3 ? m.e : m.t;   // heure d'envoi ; m.t est celle de la position
  return { vu, id: m.i, nom: String(m.n ?? '').trim().slice(0, 14) || 'Sans nom', t: m.t, pos, hors: !!m.h, pause: !!m.s, parti: !!m.q };
}

const JOUR = /^\d{4}-\d\d-\d\d$/, ID = /^[pr]-[a-z0-9-]{1,40}$/;
/** Bilan reçu d'un ami, nettoyé : { jours: { date: { p: { idPiste: [secondes de départ] }, d, z } } }, ou null. */
export function lireBilan(k) {
  if (!k || typeof k !== 'object' || !k.jours || typeof k.jours !== 'object') return null;
  const jours = {};
  for (const [j, v] of Object.entries(k.jours).slice(0, 10)) {
    if (!JOUR.test(j) || !v || typeof v.p !== 'object' || !v.p) continue;
    const p = {}; for (const [id, l] of Object.entries(v.p).slice(0, 200)) if (ID.test(id) && Array.isArray(l)) p[id] = l.filter(nombre).slice(0, 60);
    jours[j] = { p, d: nombre(v.d) ? Math.max(0, v.d) : 0, z: nombre(v.z) ? Math.max(0, v.z) : 0 };
  }
  return { jours };
}

/** Rejoint un groupe. `surAmi(ami)` à chaque message, `surLien(bool)` quand la connexion change. */
export async function rejoindreGroupe({ cle, moi, nom, surAmi, surLien, surBilan, surArrivee, surChat }) {
  const coffre = await creerCoffre(cle), vus = new Map(); let dernier = null;
  const recu = async o => {
    let m; try { m = await coffre.ouvrir(o); } catch { return; }                  // pas pour nous
    if (m?.b && m.i !== moi) { if (dernier) publier(dernier); surArrivee?.(); }                          // quelqu'un arrive : on se montre
    if (m?.c) { surChat?.(m.c, m.i, m.n); return; }
    if (m?.k) { const b = lireBilan(m.k); if (b && typeof m.i === 'string' && m.i !== moi && m.i.length <= 24) surBilan?.({ id: m.i, nom: String(m.n ?? '').trim().slice(0, 14) || 'Sans nom', ...b }); return; }
    const a = lireMessage(m, moi); if (!a || (vus.get(a.id) ?? 0) >= a.vu) return; // déjà reçu par l'autre relais
    vus.set(a.id, a.vu); surAmi(a);
  };
  const publier = async m => { const o = await coffre.fermer({ i: moi, n: nom, ...m }); return relais.map(r => r.publier(o)).some(Boolean); };
  const relais = RELAIS.map(u => new Relais(u, coffre.sujet, recu, ok => { surLien(relais.some(r => r.pret)); if (ok) publier({ b: 1 }).then(() => dernier && publier(dernier)); }));
  return {
    connecte: () => relais.some(r => r.pret),
    /** m : { p: [lon, lat], t } dans la station, { h: 1, t } ailleurs, { s: 1, t } en pause. */
    montrer(m) { dernier = m; return publier(m); },
    /** Conversation : voir chat.js. */
    discuter(c) { return publier({ c }); },
    /** Liste de ses pistes par jour, pour la comparaison entre amis (sans trace ni vitesse). */
    comparer(jours) { return publier({ k: { jours } }); },
    async quitter() { await publier({ q: 1, t: Date.now() }).catch(() => { }); setTimeout(() => relais.forEach(r => r.fermer()), 300); },
    reveiller() { for (const r of relais) if (!r.pret && r.ws?.readyState !== 0) { r.essais = 0; r.ouvrir(); } },
  };
}
