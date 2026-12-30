import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { construireGraphe, itineraire, boucle } from '../js/itineraire.js';
import { lireBulletin } from '../js/bulletin.js';

const station = JSON.parse(fs.readFileSync(new URL('../data/isola-2000.json', import.meta.url)));
const g = construireGraphe(station), village = { pos: station.village };

test('chaque piste est accessible depuis le village et permet d’y revenir', () => {
  for (const p of station.pistes) {
    assert.ok(itineraire(g, village, { id: p.id }), 'aller ' + p.nom);
    assert.ok(itineraire(g, { id: p.id }, village), 'retour ' + p.nom);
  }
});
test('le niveau maximum et les téléskis sont respectés', () => {
  for (const p of station.pistes) {
    const r = itineraire(g, village, { id: p.id }, { niveau: 'bleue', sansTeleski: true });
    if (r) for (const e of r.etapes) { assert.ok(!['rouge', 'noire'].includes(e.couleur)); assert.notEqual(e.objet?.type, 'Téléski'); }
  }
});
test('une piste fermée n’est jamais empruntée', () => {
  const r = itineraire(g, village, { id: 'p-vallon' }, { fermes: new Set(['r-mercantour']) });
  assert.ok(r && !r.etapes.some(e => e.id === 'r-mercantour'));
});
test('une boucle tient dans le temps demandé', () => {
  for (const h of [1, 2, 4]) { const r = boucle(g, village, h * 3600, { niveau: 'bleue' }); assert.ok(r && r.s <= h * 3600 && r.etapes.length); }
});
test('lecture du bulletin de la station', () => {
  const b = lireBulletin(fs.readFileSync(new URL('./bulletin.html', import.meta.url), 'utf8'), station);
  assert.equal(b.etats['p-louveteau'].etat, 'prevu'); assert.equal(b.etats['p-louveteau'].damee, true); assert.equal(b.etats['p-louveteau'].de, '09:00');
  assert.equal(b.etats['p-combe'].etat, 'ferme'); assert.equal(b.etats['r-belvedere'].etat, 'ouvert');
  assert.equal(b.neige[0].cm, 66); assert.equal(b.avalanche, 2);
  assert.throws(() => lireBulletin('<html>erreur</html>', station));
});
