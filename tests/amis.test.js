import test from 'node:test'; import assert from 'node:assert/strict';
import { nouvelleCle, creerLien, lireLien, creerCoffre, paquet, decouper, lireMessage, lireBilan } from '../js/amis.js';
test('clé et nom voyagent dans le lien', () => {
  const c = nouvelleCle(), l = creerLien('https://x.fr/SkiStations/', c, 'Les Écureuils & co');
  assert.deepEqual(lireLien('Viens : ' + l), { cle: c, titre: 'Les Écureuils & co' });
  assert.equal(lireLien('https://x.fr/#amis=' + c).titre, 'Groupe d’amis'); assert.equal(lireLien('https://x.fr/#amis=court'), null); assert.equal(lireLien(''), null);
  assert.equal(lireLien('#amis=' + c + '&nom=%E0%A4%A').cle, c); assert.equal(lireLien('#amis=' + c + '&nom=' + 'x'.repeat(200)).titre.length, 24);
});
test('chaque groupe a une clé différente de 128 bits', () => { const s = new Set(Array.from({ length: 2000 }, nouvelleCle)); assert.equal(s.size, 2000); for (const c of s) assert.equal(Buffer.from(c, 'base64url').length, 16); });
test('un message ne s’ouvre qu’avec la clé du groupe', async () => {
  const a = await creerCoffre(nouvelleCle()), b = await creerCoffre(nouvelleCle()), m = await a.fermer({ i: 'x', p: [7.1, 44.1] });
  assert.deepEqual(await a.ouvrir(m), { i: 'x', p: [7.1, 44.1] }); await assert.rejects(b.ouvrir(m)); assert.notEqual(a.sujet, b.sujet);
  assert.ok(!Buffer.from(m).toString('latin1').includes('7.1'));
});
test('découpage des paquets MQTT', () => {
  const p = paquet(0x30, new Array(300).fill(7)), t = new Uint8Array([...p, ...paquet(0x20, [0, 0]), 0x30]);
  const [l, reste] = decouper(t); assert.equal(l.length, 2); assert.equal(l[0].corps.length, 300); assert.equal(reste.length, 1);
  assert.equal(decouper(p.slice(0, 50))[0].length, 0);
});
test('les messages anormaux sont écartés', () => {
  assert.equal(lireMessage({ i: 'moi', t: 1 }, 'moi'), null); assert.equal(lireMessage({ i: 'a', t: Date.now() + 1e9 }, 'moi'), null); assert.equal(lireMessage(null, 'moi'), null);
  assert.equal(lireMessage({ i: 'a', t: 1, p: ['x', 2] }, 'moi').pos, null); assert.equal(lireMessage({ i: 'a', t: 1, n: 'x'.repeat(99) }, 'moi').nom.length, 14);
});
test('heure de présence et heure de position sont distinctes', () => {
  const n = Date.now(); const a = lireMessage({ i: 'a', t: n - 60000, e: n, p: [7.1, 44.1] }, 'moi', n); assert.equal(a.vu, n); assert.equal(a.t, n - 60000);
  assert.equal(lireMessage({ i: 'a', t: n }, 'moi', n).vu, n); assert.equal(lireMessage({ i: 'a', t: n, e: n + 1e9 }, 'moi', n).vu, n);
});
test('les bilans reçus sont nettoyés', () => {
  assert.equal(lireBilan(null), null); assert.equal(lireBilan({ jours: 3 }), null);
  assert.deepEqual(lireBilan({ jours: { '2026-12-31': { p: { 'p-vallon': [1, 'x', 2], '<b>': [1] }, d: 'x', z: 5 }, hier: { p: {} } } }), { jours: { '2026-12-31': { p: { 'p-vallon': [1, 2] }, d: 0, z: 5 } } });
});
