import test from 'node:test'; import assert from 'node:assert/strict';
import { Salon, nettoyer, identifiant } from '../js/chat.js';

/** Petit réseau simulé : deux relais (chaque message arrive deux fois), écho à l'expéditeur, coupures possibles. */
function reseau() {
  const membres = new Map(), file = []; let trafic = 0;
  const vider = () => { let n = 0; while (file.length && n++ < 5000) file.shift()(); };
  const entrer = (moi, nom, messages) => {
    const m = { enLigne: true }; membres.set(moi, m);
    m.salon = new Salon({ moi, nom, messages, hasard: () => 0, plusTard: f => file.push(f), publier: c => { if (!m.enLigne) return; trafic++; const s = JSON.stringify(c); for (const x of membres.values()) for (let k = 0; k < 2; k++) file.push(() => { if (x.enLigne) { const d = JSON.parse(s); x.salon.entendu(d, moi); x.salon.recevoir(d, moi, nom); } }); } });
    return m;
  };
  return { entrer, vider, get trafic() { return trafic; } };
}
const textes = m => m.salon.liste.map(x => x.x);

test('un message arrive une seule fois, avec accusé de réception', () => {
  const r = reseau(), a = r.entrer('auteurA', 'Pedro'), b = r.entrer('auteurB', 'Léa'); a.salon.envoyer('Salut'); r.vider();
  assert.deepEqual(textes(b), ['Salut']); assert.equal(b.salon.nonLus, 1); assert.equal(a.salon.nonLus, 0); assert.equal(a.salon.liste[0].e, 1); assert.deepEqual(Object.values(a.salon.liste[0].r), ['Léa']);
  b.salon.toutLu(); assert.equal(b.salon.nonLus, 0);
});
test('hors réseau, les messages attendent puis partent ; ceux manqués sont rattrapés', () => {
  const r = reseau(), a = r.entrer('auteurA', 'Pedro'), b = r.entrer('auteurB', 'Léa'); b.enLigne = false;
  a.salon.envoyer('Rendez-vous à midi'); b.salon.envoyer('Je suis dans le télésiège'); r.vider();
  assert.equal(b.salon.liste[0].e, undefined); assert.equal(textes(b).length, 1);
  b.enLigne = true; b.salon.arriver(); r.vider();
  assert.deepEqual(textes(a).sort(), textes(b).sort()); assert.equal(textes(a).length, 2); assert.equal(b.salon.liste.find(m => m.a === 'auteurB').e, 1);
});
test('un ami rattrape les messages d’un absent grâce à un troisième', () => {
  const r = reseau(), a = r.entrer('auteurA', 'Pedro'), b = r.entrer('auteurB', 'Léa'); for (let k = 0; k < 70; k++) a.salon.envoyer('m' + k); r.vider(); a.enLigne = false;
  const c = r.entrer('auteurC', 'Tom'); c.salon.arriver(); r.vider(); assert.equal(textes(c).length, 70); assert.deepEqual(textes(c), textes(b));
});
test('deux amis ne renvoient pas deux fois les mêmes messages', () => {
  const r = reseau(), a = r.entrer('auteurA', 'P'); r.entrer('auteurB', 'L'); for (let k = 0; k < 20; k++) a.salon.envoyer('m' + k); r.vider();
  const c = r.entrer('auteurC', 'T'), avant = r.trafic; c.salon.arriver(); r.vider(); assert.equal(textes(c).length, 20); assert.ok(r.trafic - avant <= 5, 'envois : ' + (r.trafic - avant));
});
test('les messages anormaux sont écartés ou nettoyés', () => {
  const n = Date.now(), ok = { i: identifiant(), a: 'auteurA', n: 'x'.repeat(50), t: n + 1e9, x: ' a\u202eb '.repeat(400) }, m = nettoyer(ok, n);
  assert.equal(m.t, n); assert.equal(m.n.length, 14); assert.ok([...m.x].length <= 500 && !m.x.includes('\u202e'));
  assert.equal(nettoyer({ ...ok, x: '  ' }, n), null); assert.equal(nettoyer({ ...ok, i: '<b>' }, n), null); assert.equal(nettoyer({ ...ok, t: 1 }, n), null); assert.equal(nettoyer(null, n), null); assert.equal(nettoyer({ ...ok, p: [1] }, n).p, undefined);
  const s = new Salon({ moi: 'auteurA', nom: 'P', publier() { }, plusTard() { } }); s.recevoir({ m: 'x', r: 3, s: {} }, 'auteurB', 'L'); s.recevoir(null, 'auteurB'); assert.equal(s.liste.length, 0);
});
test('au plus 300 messages sont gardés', () => { const s = new Salon({ moi: 'auteurA', nom: 'P', publier() { }, plusTard() { } }); for (let k = 0; k < 350; k++) s.envoyer('m' + k); assert.equal(s.liste.length, 300); assert.equal(s.par.size, 300); assert.equal(s.liste.at(-1).x, 'm349'); });
