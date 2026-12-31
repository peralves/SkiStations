import { CarteStation, TEINTES } from './carte.js';
import { preparerRelief } from './relief.js';
import { construireGraphe, itineraire, boucle, NIVEAUX } from './itineraire.js';
import { chargerBulletin, cle } from './bulletin.js';
import { chargerMeteo, ciel } from './meteo.js';
import { plusProche, distance } from './geo.js';
import { profil, legende } from './profil.js';
import { iconeRemontee } from './icones.js';
import { telecharger } from './gpx.js';
import { preparerAnalyse, analyser, resumer as totaux, enCommun } from './analyse.js';
import * as journal from './journal.js';
import { courbeJour, barresJours } from './stats.js';
import { Salon } from './chat.js';
import { entrerPoche, pochePossible, pocheActive, reveillerPoche } from './poche.js';
import { lire, ecrire } from './stock.js';
import { nouvelleCle, creerLien, lireLien, nettoyerNom, rejoindreGroupe } from './amis.js';
import { dessinerQr, scanner, lirePhoto } from './qr.js';

const $ = id => document.getElementById(id), contenu = $('contenu'), feuille = $('feuille');
const STATION = 'isola-2000';
const json = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f); return r.json(); };
const nb = (n, u = '') => n.toLocaleString('fr-FR') + u.replace(' ', '\u00a0');
const km = m => m < 1000 ? nb(Math.round(m / 10) * 10, ' m') : nb(Math.round(m / 100) / 10, ' km');
const duree = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + '\u00a0min' : Math.floor(m / 60) + '\u00a0h\u00a0' + String(m % 60).padStart(2, '0'); };
const ICONES = { coche: '<svg viewBox="0 0 24 24"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>', croix: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', toit: '<svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v9H4z"/></svg>' };

let station, carte, graphe, altitude, objets;
let bulletin = null, meteo = null, erreurBulletin = false;
let vue = 'carte', choix = null, position = null, veille = null, centrer = false, poserToit = false, repereMoi, repereToit;
const faites = new Set(lire('faites', [])), favoris = new Set(lire('favoris', []));
let toit = lire('toit', null);
const filtre = { genre: 'pistes', couleurs: new Set(), ouvertes: false, damees: false, reste: false, favoris: false, pmin: 0, pmax: Infinity, lmin: 0, lmax: Infinity, tri: 'couleur', texte: '', texteRemontees: '' };
const plan = { mode: 'aller', de: 'village', vers: '', niveau: 'rouge', sansTeleski: false, ouvert: true, heures: 2, resultat: null, etape: 0, echec: '' };

/* ---------- état des pistes ---------- */
const perime = () => !bulletin || Date.now() - bulletin.lu > 18 * 3600e3;
const etat = id => perime() ? 'inconnu' : bulletin.etats[id]?.etat ?? 'inconnu';
const accessible = id => ['ouvert', 'prevu', 'retard'].includes(etat(id));
const marque = o => o && !o.couleur ? `<i class="cable">${iconeRemontee(o.type)}</i>` : '<i class="jalon"></i>';
const feminin = o => !!o.couleur || o.type === 'Télécabine';
function libelleEtat(id) {
  const e = perime() ? null : bulletin.etats[id], h = e?.de ? ` ${e.de}–${e.a}` : '';
  const f = feminin(objets.get(id)) ? 'e' : '';
  return { ouvert: ['ok', 'Ouvert' + f + h], prevu: ['ok', 'Prévu' + f + h], retard: ['nsp', 'Retardé' + f], ferme: ['non', 'Fermé' + f] }[e?.etat] ?? ['nsp', 'État inconnu'];
}
const puceEtat = id => { const [c, t] = libelleEtat(id); return `<span class="etat ${c}">${t}</span>`; };

function resumer() {
  const n = l => l.filter(o => accessible(o.id)).length;
  $('resume').textContent = perime() ? (erreurBulletin ? 'Bulletin indisponible, pas de réseau' : 'Lecture du bulletin…')
    : `${n(station.pistes)}/${station.pistes.length} pistes · ${n(station.remontees)}/${station.remontees.length} remontées${bulletin.maj ? ' · ' + quand(bulletin.maj) : ''}`;
}
const quand = iso => { const [j, h] = iso.split('T'), d = new Date(), loc = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return j === loc ? h : j.slice(8) + '/' + j.slice(5, 7) + ' ' + h; };

async function actualiser() {
  try { bulletin = await chargerBulletin(station); erreurBulletin = false; ecrire('bulletin', bulletin); }
  catch { erreurBulletin = true; }
  resumer(); redessiner();
  if (vue === 'neige' || (['pistes', 'filtre'].includes(vue) && !document.activeElement?.matches('input'))) afficher();
  try { meteo = await chargerMeteo(station.meteo); ecrire('meteo', meteo); if (vue === 'neige') afficher(); } catch { /* la dernière météo reste affichée */ }
}

/* ---------- feuille ---------- */
const crans = { ferme: () => 0, bas: () => Math.min(innerHeight * 0.57, 488), haut: () => innerHeight - 84 };
function cran(c) {
  feuille.dataset.cran = c; feuille.style.setProperty('--h', crans[c]() + 'px');
  document.body.classList.toggle('volet', c !== 'ferme');
}
const hauteur = () => innerWidth >= 860 || feuille.dataset.cran === 'ferme' ? 0 : crans.bas();
{
  let y0, h0, bouge;
  const p = $('poignee');
  p.onpointerdown = e => { y0 = e.clientY; h0 = feuille.offsetHeight; bouge = false; p.setPointerCapture(e.pointerId); feuille.classList.add('glisse'); };
  p.onpointermove = e => { if (y0 == null) return; if (Math.abs(e.clientY - y0) > 5) bouge = true; feuille.style.setProperty('--h', Math.max(0, Math.min(crans.haut(), h0 + y0 - e.clientY)) + 'px'); };
  p.onpointerup = p.onpointercancel = e => {
    if (y0 == null) return; feuille.classList.remove('glisse');
    const h = feuille.offsetHeight, dy = e.clientY - y0; y0 = null;
    if (!bouge) return;
    if (dy < -40) cran('haut'); else if (dy > 40) h < crans.bas() * 0.8 ? fermer() : cran('bas'); else cran(h > (crans.bas() + crans.haut()) / 2 ? 'haut' : 'bas');
  };
  p.onclick = () => { if (!bouge) cran(feuille.dataset.cran === 'haut' ? 'bas' : 'haut'); };
}
function fermer() { choisir(null, false); aller('carte'); }

function aller(v) {
  if (vue === 'filtre' && v === 'carte' && filtreActif() && retenues().length) setTimeout(() => vue === 'carte' && !choix && carte.cadrer(retenues().map(p => p.trace), 0), 60);
  vue = v;
  document.querySelectorAll('#onglets button').forEach(b => b.dataset.vue === (v === 'filtre' ? 'carte' : v) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (v !== 'carte') { choix = null; carte.choisir(null); }
  $('b-filtre').setAttribute('aria-pressed', v === 'filtre');
  cran(v === 'carte' ? (choix ? 'bas' : 'ferme') : v === 'filtre' ? 'bas' : v === 'parcours' && plan.resultat ? 'bas' : 'haut');
  contenu.scrollTop = 0; afficher(); if (v === 'stats') chargerStats();
  if (v === 'chat') { lireChat(); basDuFil(); setTimeout(basDuFil, 380); }
}
function afficher() {
  const enChat = vue === 'chat' && !choix && !!groupe && !invitation; document.body.classList.toggle('chat', enChat); $('composeur').hidden = !enChat;
  contenu.innerHTML = choix ? fiche(choix) : { carte: () => '', pistes: vuePistes, parcours: vueParcours, neige: vueNeige, amis: vueAmis, stats: vueStats, chat: vueChat, filtre: vueFiltre }[vue]();
}
function dire(t) { const m = $('message'); m.textContent = t; m.classList.add('vu'); clearTimeout(dire.t); dire.t = setTimeout(() => m.classList.remove('vu'), 3500); }

/* ---------- fiche d'une piste ou remontée ---------- */
function choisir(id, montrer = true) {
  choix = id ? objets.get(id) : null; carte.choisir(choix);
  if (!choix) return;
  $('b-filtre').setAttribute('aria-pressed', false); vue = 'carte'; document.querySelectorAll('#onglets button').forEach(b => b.dataset.vue === 'carte' ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  cran('bas'); contenu.scrollTop = 0; afficher();
  if (montrer) carte.cadrer([choix.trace], hauteur());
}
const chiffres = l => '<dl class="chiffres">' + l.filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('') + '</dl>';
function fiche(o) {
  const piste = !!o.couleur, e = perime() ? {} : bulletin.etats[o.id] ?? {};
  const ici = piste && position ? plusProche(position.pos, o.trace) : null;
  return `<div class="entete ${o.couleur ?? ''}">${marque(o)}<div><h2 class="titre">${o.nom}</h2><p class="sous">${piste ? 'Piste ' + o.couleur : o.type + (o.rapide ? ' rapide' : '')}<span class="ecart"></span>${puceEtat(o.id)}</p></div><button class="fermer" type="button" data-f="fermer" aria-label="Fermer">${ICONES.croix}</button></div>`
    + (piste ? profil(o.trace, ici?.d < 40 ? ici.le : null) + legende
      + chiffres([['Longueur', km(o.longueur)], ['Dénivelé', nb(o.haut - o.bas, ' m')], ['Pente max', Math.round(degres(o.penteMax)) + '°'], e.damee != null && ['Damée', e.damee ? 'Oui' : 'Non']])
      + `<div class="actions"><button class="action principale" type="button" data-f="yaller">Y aller</button><button class="action" type="button" data-f="faite" aria-pressed="${faites.has(o.id)}">${faites.has(o.id) ? 'Déjà faite' : 'Marquer faite'}</button><button class="action" type="button" data-f="favori" aria-pressed="${favoris.has(o.id)}">${favoris.has(o.id) ? 'Dans mes favoris' : 'Ajouter aux favoris'}</button><button class="action" type="button" data-f="gpx">Fichier GPX</button></div>`
      : chiffres([['Longueur', km(o.longueur)], ['Départ', nb(o.bas, ' m')], ['Arrivée', nb(o.haut, ' m')], o.places && ['Places', o.places], o.debit && ['Débit', nb(o.debit, '/h')]])
      + '<div class="actions"><button class="action principale large" type="button" data-f="yaller">Y aller</button></div>');
}

/* ---------- liste ---------- */
function rang(o, extra = '') {
  const piste = !!o.couleur, ferme = etat(o.id) === 'ferme';
  return `<li class="rang ${o.couleur ?? ''} ${ferme ? 'fermee' : ''}"><button type="button" data-f="voir" data-id="${o.id}">${marque(o)}<span><b>${o.nom}${favoris.has(o.id) ? ' ★' : ''}</b><span class="sous">${piste ? `${km(o.longueur)}, ${o.haut - o.bas} m de dénivelé, max ${pente(o.penteMax)}` : `${o.type}${o.rapide ? ' rapide' : ''}, ${o.bas} à ${o.haut} m`}</span><br>${puceEtat(o.id)}</span></button>${extra}</li>`;
}
function listeFiltree() {
  if (filtre.genre === 'remontees') return station.remontees.filter(r => cle(r.nom).includes(cle(filtre.texteRemontees)) && (!filtre.remOuvertes || accessible(r.id))).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const tri = { couleur: (a, b) => NIVEAUX.indexOf(a.couleur) - NIVEAUX.indexOf(b.couleur) || a.nom.localeCompare(b.nom, 'fr'), nom: (a, b) => a.nom.localeCompare(b.nom, 'fr'), longueur: (a, b) => b.longueur - a.longueur, douce: (a, b) => a.penteMax - b.penteMax, raide: (a, b) => b.penteMax - a.penteMax }[filtre.tri];
  return retenues().sort(tri);
}
const degres = pc => Math.atan(pc / 100) * 180 / Math.PI, pente = pc => `${Math.round(degres(pc))}° (${pc}\u00a0%)`;
/** Une piste passe-t-elle le filtre en cours ? Sert à la liste et à la carte. */
const passe = p => cle(p.nom).includes(cle(filtre.texte)) && (!filtre.couleurs.size || filtre.couleurs.has(p.couleur)) && (!filtre.ouvertes || accessible(p.id)) && (!filtre.damees || (!perime() && bulletin.etats[p.id]?.damee === true))
  && (!filtre.reste || !faites.has(p.id)) && (!filtre.favoris || favoris.has(p.id)) && degres(p.penteMax) >= filtre.pmin && degres(p.penteMax) <= filtre.pmax && p.longueur >= filtre.lmin && p.longueur <= filtre.lmax;
const filtreActif = () => !!(cle(filtre.texte) || filtre.couleurs.size || filtre.ouvertes || filtre.damees || filtre.reste || filtre.favoris || filtre.pmin || filtre.pmax < Infinity || filtre.lmin || filtre.lmax < Infinity);
const retenues = () => station.pistes.filter(passe);
function redessiner() {
  carte.dessiner(etat, passe);
  const actif = filtreActif(); $('b-filtre').classList.toggle('actif', actif); $('outils').classList.toggle('filtre', actif);
  $('b-filtre').setAttribute('aria-label', actif ? `Filtrer les pistes, filtre actif : ${retenues().length} sur ${station.pistes.length}` : 'Filtrer les pistes');
}
/** Après un changement de filtre : carte, compteur, puis cadrage sur les pistes retenues. */
function filtrer(rendre = true) {
  redessiner(); if (rendre) garder(); else { $('liste').innerHTML = lignesListe(); compter(); if ($('effacer-filtre')) $('effacer-filtre').hidden = !filtreActif(); }
  clearTimeout(filtrer.t); filtrer.t = setTimeout(() => { const l = retenues(); if (vue === 'filtre' && l.length && filtreActif()) carte.cadrer(l.map(p => p.trace), hauteur()); }, 350);
}
function viderFiltre() { filtre.couleurs.clear(); Object.assign(filtre, { ouvertes: false, damees: false, reste: false, favoris: false, pmin: 0, pmax: Infinity, lmin: 0, lmax: Infinity, texte: '' }); redessiner(); }
const compter = () => contenu.querySelectorAll('.compte-filtre').forEach(c => { c.innerHTML = texteCompte(); });
/** « 12 / 44 pistes » : ce que montre la liste, sur le total. */
const texteCompte = () => { const P = filtre.genre === 'pistes'; return `<b>${listeFiltree().length}</b> / ${station[filtre.genre].length} ${P ? 'pistes' : 'remontées'}`; };
const pucesCouleur = () => NIVEAUX.map(c => puce('couleur', c[0].toUpperCase() + c.slice(1) + 's', filtre.couleurs.has(c), 'couleur ' + c)).join('');
const pucesEtat = () => puce('ouvertes', 'Ouvertes', filtre.ouvertes) + puce('damees', 'Damées', filtre.damees) + puce('reste', 'À faire', filtre.reste) + puce('favoris', 'Favoris', filtre.favoris);
/** Réglages des doubles curseurs : pas, échelle, écriture d'une valeur. Les bornes sont dans filtre.<clé>min et filtre.<clé>max. */
const REGLETTES = {
  p: { nom: 'Pente la plus forte', pas: 5, valeur: p => degres(p.penteMax), ecrire: v => v + '°', reperes: true },
  l: { nom: 'Longueur', pas: 100, valeur: p => p.longueur, ecrire: km },
};
const echelle = k => { const { pas, valeur } = REGLETTES[k]; return Math.ceil(Math.max(...station.pistes.map(valeur)) / pas) * pas; };
function texteBornes(k) { const a = filtre[k + 'min'], b = filtre[k + 'max'], { ecrire: e } = REGLETTES[k]; return !a && b === Infinity ? 'toutes' : !a ? 'jusqu’à ' + e(b) : b === Infinity ? 'au moins ' + e(a) : `de ${e(a)} à ${e(b)}`; }
/** Deux curseurs superposés : seules les pastilles réagissent au doigt. Au bout de l'échelle, pas de limite. */
function curseurDouble(k) {
  const { nom, pas, ecrire: e, reperes } = REGLETTES[k], max = echelle(k), a = filtre[k + 'min'], b = Math.min(filtre[k + 'max'], max);
  const un = (id, v, quoi) => `<input type="range" id="${id}" data-regle="${k}" min="0" max="${max}" step="${pas}" value="${v}" aria-label="${nom}, ${quoi}" aria-valuetext="${e(v)}">`;
  const crans = reperes ? `<div class="reperes" aria-hidden="true">${Array.from({ length: max / pas + 1 }, (_, i) => `<i style="--x:${i * pas / max}">${e(i * pas)}</i>`).join('')}</div>` : '';
  return `<div class="curseur"><span>${nom}<output id="valeur-${k}">${texteBornes(k)}</output></span><div class="double" style="--a:${a / max};--b:${b / max}">${un(k + 'min', a, 'minimum')}${un(k + 'max', b, 'maximum')}</div>${crans}</div>`;
}
function glisserBorne(c) {
  const k = c.dataset.regle, { pas, ecrire: e } = REGLETTES[k], max = +c.max, A = $(k + 'min'), B = $(k + 'max');
  if (c === A) A.value = Math.min(+A.value, +B.value - pas); else B.value = Math.max(+B.value, +A.value + pas);   // les pastilles ne se croisent pas
  filtre[k + 'min'] = +A.value; filtre[k + 'max'] = +B.value >= max ? Infinity : +B.value;
  c.parentElement.style.setProperty('--a', A.value / max); c.parentElement.style.setProperty('--b', B.value / max);
  A.style.zIndex = +A.value > max / 2 ? 2 : ''; c.setAttribute('aria-valuetext', e(+c.value)); $('valeur-' + k).textContent = texteBornes(k); filtrer(false);
}
function vueFiltre() {
  filtre.genre = 'pistes';
  return `<div class="entete"><div><h2 class="compte">Filtrer les pistes</h2><p class="compte-filtre" aria-live="polite">${texteCompte()}</p></div><button class="fermer" type="button" data-f="fermer" aria-label="Fermer le filtre">${ICONES.croix}</button></div>
    <div class="formulaire"><div class="ligne defile">${pucesCouleur()}</div><div class="ligne defile">${pucesEtat()}</div>
    ${curseurDouble('p')}${curseurDouble('l')}
    <button class="action" id="effacer-filtre" type="button" data-f="effacerfiltre" ${filtreActif() ? '' : 'hidden'}>Tout effacer</button></div>
    <div class="barre-liste"><input type="search" id="recherche" placeholder="Nom de la piste" aria-label="Nom de la piste" value="${html(filtre.texte)}"><p class="compte-filtre" aria-hidden="true">${texteCompte()}</p></div><ul id="liste" class="longue">${lignesListe()}</ul>`;
}
const lignesListe = () => { const l = listeFiltree(); return l.length ? l.map(o => rang(o, o.couleur ? `<button class="coche" type="button" data-f="cocher" data-id="${o.id}" aria-pressed="${faites.has(o.id)}" aria-label="${o.nom} : piste faite">${ICONES.coche}</button>` : '')).join('') : '<li class="vide">Aucun résultat. Retirez un filtre pour élargir la liste.</li>'; };
const puce = (f, t, on, c = '') => `<button class="puce ${c}" type="button" data-f="${f}" aria-pressed="${on}">${t}</button>`;
const segments = (f, l, v, c = '') => `<div class="segments ${c}">${l.map(([k, t]) => `<button type="button" data-f="${f}" data-v="${k}" class="${c ? k : ''}" aria-pressed="${String(k) === String(v)}">${t}</button>`).join('')}</div>`;
function vuePistes() {
  const P = filtre.genre === 'pistes', n = station.pistes.filter(p => faites.has(p.id)).length;
  return `<div class="outils-liste">${segments('genre', [['pistes', 'Pistes'], ['remontees', 'Remontées']], filtre.genre)}
    <div class="ligne"><input type="search" id="recherche" placeholder="Chercher" aria-label="Chercher un nom" value="${html(P ? filtre.texte : filtre.texteRemontees)}">${P ? `<select id="tri" aria-label="Trier">${[['couleur', 'Par couleur'], ['nom', 'Par nom'], ['longueur', 'Plus longues'], ['douce', 'Plus douces'], ['raide', 'Plus raides']].map(([k, t]) => `<option value="${k}" ${k === filtre.tri ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}</div>
    <div class="ligne defile">${P ? pucesCouleur() + pucesEtat() : puce('remouvertes', 'Ouvertes', filtre.remOuvertes)}</div></div>
    <div class="entre"><p class="compte-filtre" aria-live="polite">${texteCompte()}</p>${P ? `<p class="sous">${n} faite${n > 1 ? 's' : ''}</p>` : ''}</div>
    ${P ? `<div class="avance"><i style="width:${n / station.pistes.length * 100}%"></i></div>` : ''}
    <ul id="liste" style="margin-top:10px">${lignesListe()}</ul>`;
}

/* ---------- parcours ---------- */
const lieu = k => k.startsWith('ami:') ? { pos: amis.get(k.slice(4))?.pos } : k === 'moi' ? position && { pos: position.pos } : k === 'toit' ? toit && { pos: toit } : k === 'village' ? { pos: station.village } : objets.get(k)?.trace ? { id: k } : { pos: station.parkings.find(p => p.id === k)?.pos };
function optionsLieux(v, arrivee) {
  const o = (k, t) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`, groupe = (t, l) => `<optgroup label="${t}">${l.map(x => o(x.id, x.nom)).join('')}</optgroup>`;
  const abc = l => l.slice().sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return (arrivee ? o('', 'Choisir…') : '') + o('moi', 'Ma position') + (toit ? o('toit', 'Mon hébergement') : '') + (arrivee ? [...amis.values()].filter(enVue).map(a => o('ami:' + html(a.id), html(a.nom))).join('') : '') + o('village', 'Front de neige, village') + groupe('Parkings', station.parkings) + groupe(arrivee ? 'Pistes' : 'En bas de la piste', abc(station.pistes)) + groupe(arrivee ? 'Départ de remontée' : 'En haut de la remontée', abc(station.remontees));
}
function vueParcours() {
  const r = plan.resultat;
  const form = `<div class="formulaire">${segments('mode', [['aller', 'Aller quelque part'], ['boucle', 'Faire une boucle']], plan.mode)}
    <label>Départ<select id="de">${optionsLieux(plan.de, false)}</select></label>
    ${plan.mode === 'aller' ? `<label>Arrivée<select id="vers">${optionsLieux(plan.vers, true)}</select></label>` : `<div class="champ">Durée${segments('heures', [[1, '1 h'], [2, '2 h'], [3.5, '3 h 30'], [6, 'Journée']], plan.heures)}</div>`}
    <div class="champ">Niveau maximum${segments('niveau', NIVEAUX.map(n => [n, n[0].toUpperCase() + n.slice(1)]), plan.niveau, 'niveaux')}</div>
    <div class="ligne defile">${puce('sansteleski', 'Sans téléski', plan.sansTeleski)}${puce('ouvert', 'Pistes ouvertes seulement', plan.ouvert)}</div>
    <button class="action principale" type="button" data-f="calculer">${plan.mode === 'aller' ? 'Trouver le chemin' : 'Composer la boucle'}</button>
    ${plan.echec ? `<p role="alert"><b>${plan.echec}</b></p>` : ''}</div>`;
  if (!r) return `<h2 class="titre" style="margin-bottom:12px">Parcours</h2>${form}`;
  return `<div class="entete"><div><h2 class="titre">${duree(r.s)}</h2><p class="sous">${km(r.distance)} de descente, ${nb(r.descente, ' m')} de dénivelé${r.remontees ? `, ${r.remontees} remontée${r.remontees > 1 ? 's' : ''}` : ''}</p></div><button class="fermer" type="button" data-f="effacer" aria-label="Effacer le parcours">${ICONES.croix}</button></div>
    <ol class="etapes">${r.etapes.map((e, i) => `<li class="rang ${e.couleur ?? ''} ${i === plan.etape ? 'active' : ''}"><button type="button" data-f="etape" data-i="${i}">${marque(e.genre === 'piste' ? null : e.objet)}<span><b>${e.genre === 'piste' ? (e.objet ? e.objet.nom : 'Liaison') : e.objet.nom}</b><span class="sous">${e.genre === 'piste' ? `Descendre ${km(e.d)}, ${Math.abs(e.denivele)} m de dénivelé` : `Prendre ${feminin(e.objet) ? 'la' : 'le'} ${e.objet.type.toLowerCase()}, environ ${duree(e.s)}`}</span></span></button></li>`).join('')}</ol>
    <div class="actions" style="margin-top:14px"><button class="action" type="button" data-f="cadrer">Voir en entier</button><button class="action" type="button" data-f="gpxparcours">Fichier GPX</button></div>
    <p class="note">Durées estimées, attente courte comprise. Suivez toujours le balisage et les fermetures sur place.</p>
    <h3 class="titre moyen">Modifier</h3>${form}`;
}
function calculer() {
  plan.echec = ''; plan.resultat = null; plan.etape = 0;
  const de = lieu(plan.de), options = { niveau: plan.niveau, sansTeleski: plan.sansTeleski, fermes: new Set(plan.ouvert ? [...objets.keys()].filter(id => etat(id) === 'ferme') : []) };
  if (!de?.pos && !de?.id) { plan.echec = 'Position inconnue. Touchez la flèche sur la carte pour vous localiser.'; if (plan.de === 'moi') localiser(); }
  else if (plan.mode === 'aller') {
    const vers = plan.vers && lieu(plan.vers);
    if (!vers?.pos && !vers?.id) plan.echec = plan.vers === 'moi' ? 'Position inconnue. Touchez la flèche sur la carte.' : 'Choisissez une arrivée.';
    else { plan.resultat = itineraire(graphe, de, vers, options); if (!plan.resultat?.etapes.length) { plan.resultat = null; plan.echec = plan.de === plan.vers ? 'Départ et arrivée sont au même endroit.' : options.fermes.has(plan.vers) ? 'Cette destination est fermée. Désactivez « Pistes ouvertes seulement » pour voir le chemin quand même.' : 'Aucun chemin avec ces critères. Augmentez le niveau ou autorisez les téléskis.'; } }
  } else {
    const p = de.pos ? de : { pos: objets.get(de.id).trace.at(-1) };
    plan.resultat = boucle(graphe, p, plan.heures * 3600, options, new Set(filtre.reste ? faites : []));
    if (!plan.resultat) plan.echec = 'Aucune boucle possible avec ces critères. Augmentez la durée ou le niveau.';
  }
  suivreParcours.le = 0; carte.montrerParcours(plan.resultat?.etapes);
  if (plan.resultat) { cran('bas'); carte.cadrer(plan.resultat.etapes.map(e => e.trace), hauteur()); }
  afficher(); contenu.scrollTop = 0;
}

/* ---------- neige et météo ---------- */
const RISQUE = ['', 'Faible', 'Limité', 'Marqué', 'Fort', 'Très fort'], TEINTE = ['', '#ccff66', '#ffff00', '#ff9900', '#ff0000', '#d0001a'];
function vueNeige() {
  const b = bulletin, maint = Date.now(), h = (meteo?.heures ?? []).filter(x => { const t = new Date(x.t).getTime(), H = +x.t.slice(11, 13); return t > maint - 3600e3 && H >= 8 && H <= 18; }).slice(0, 14);
  const jour = t => new Date(t + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' });
  return `<h2 class="titre">Neige et météo</h2><p class="sous" style="margin:4px 0 16px">${b ? `Bulletin de la station, ${b.maj ? quand(b.maj) : 'heure inconnue'}${perime() ? '. Trop ancien pour l’état des pistes.' : ''}` : erreurBulletin ? 'Bulletin indisponible. Vérifiez le réseau, puis réessayez.' : 'Lecture du bulletin…'}</p>
    ${b?.neige?.length ? `<section class="bloc"><h3>Hauteur de neige</h3><div class="hauteurs">${b.neige.map(n => `<div class="hauteur" style="--n:${Math.min(92, n.cm / 200 * 100)}%"><i></i><strong>${n.cm} cm</strong><span>${n.lieu}, ${nb(n.alt, ' m')}</span></div>`).join('')}</div><p class="sous" style="margin-top:8px">Dernière chute le ${b.neige[0].le.slice(0, 5)} : ${b.neige.map(n => `${n.derniere} cm à ${nb(n.alt, ' m')}`).join(', ')}</p></section>` : ''}
    ${b?.avalanche ? `<section class="bloc"><h3>Risque d’avalanche</h3><div class="risque"><ol aria-label="Niveau ${b.avalanche} sur 5">${[1, 2, 3, 4, 5].map(i => `<li class="${i === b.avalanche ? 'la' : ''}" style="--r:${TEINTE[i]}">${i}</li>`).join('')}</ol><b>${RISQUE[b.avalanche]}</b></div><p class="sous" style="margin-top:8px">Hors-piste : consultez le <a class="lien" href="https://meteofrance.com/meteo-montagne" target="_blank" rel="noopener">bulletin complet de Météo-France</a>.</p></section>` : ''}
    ${h.length ? `<section class="bloc"><h3>Heure par heure à ${nb(station.meteo.alt, ' m')}</h3><ul class="heures defile">${h.map(x => `<li>${x.t.slice(8, 10) !== h[0].t.slice(8, 10) && x.t.slice(11, 13) === '08' ? 'dem. ' : ''}${+x.t.slice(11, 13)} h<b>${x.temp}°</b>${ciel(x.code)}<br>${x.rafales} km/h</li>`).join('')}</ul></section>` : ''}
    ${meteo ? `<section class="bloc"><h3>Prochains jours</h3><ul class="jours">${meteo.jours.filter(j => new Date(j.t + 'T23:59') > maint).map(j => `<li><span><span style="text-transform:capitalize">${jour(j.t)}</span><br><span class="sous">${ciel(j.code)}${j.neige >= 0.5 ? `, ${Math.round(j.neige)} cm de neige` : ''}, rafales ${j.rafales} km/h</span></span><b>${j.min}°</b><b>${j.max}°</b></li>`).join('')}</ul></section>` : ''}
    <div class="actions"><button class="action" type="button" data-f="actualiser">Actualiser</button><button class="action" type="button" data-f="poser">${toit ? 'Déplacer mon hébergement' : 'Placer mon hébergement'}</button></div>
    <p class="note">Sources : <a href="${station.bulletin}" target="_blank" rel="noopener">bulletin de la station</a>, météo <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>, tracés © contributeurs OpenStreetMap, relief IGN. Appli indépendante de la station. Elle ne remplace ni le balisage, ni les consignes des pisteurs.</p>`;
}

/* ---------- position ---------- */
function localiser() {
  if (!navigator.geolocation) return dire('Ce navigateur ne donne pas la position.');
  if (veille != null && !centrer) { centrer = true; if (position) carte.map.easeTo({ center: position.pos, zoom: Math.max(15, carte.map.getZoom()), offset: [0, -hauteur() / 2] }); return boutonPosition(); }
  if (veille != null && (partage() || suiviActif)) { centrer = false; dire(partage() ? 'Carte libre. Vos amis voient toujours votre position.' : 'Carte libre. Le suivi de vos descentes continue.'); return boutonPosition(); }   // le partage et le suivi s'arrêtent seulement depuis leur onglet
  if (veille != null) { navigator.geolocation.clearWatch(veille); veille = null; centrer = false; position = null; repereMoi?.remove(); repereMoi = null; $('suivi').hidden = true; return boutonPosition(); }
  centrer = true; dire('Recherche de votre position…'); ecouter();
}
function ecouter() {
  veille ??= navigator.geolocation.watchPosition(recevoir, e => {
    if (e.code === 1 || !position) dire(e.code === 1 ? 'Position refusée. Autorisez-la dans les réglages du navigateur.' : 'Position introuvable. Réessayez à ciel ouvert.');
    if (e.code === 1) { navigator.geolocation.clearWatch(veille); veille = null; centrer = false; boutonPosition(); }
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  boutonPosition();
}
function boutonPosition() { const b = $('b-position'); b.setAttribute('aria-pressed', veille != null); b.dataset.etat = centrer ? 'suivi' : ''; }
function recevoir({ coords: c }) {
  const pos = [c.longitude, c.latitude], [o, s, e, n] = station.emprise, dedans = pos[0] > o && pos[0] < e && pos[1] > s && pos[1] < n, premier = !position;
  position = { pos, precision: c.accuracy, t: Date.now(), dedans }; annoncer();
  if (dedans && enregistrer && c.accuracy <= 45) journal.noter([Date.now(), +pos[0].toFixed(6), +pos[1].toFixed(6), Number.isFinite(c.speed) ? +c.speed.toFixed(2) : null, Math.round(c.accuracy)]);
  $('suivi').hidden = false;
  if (!dedans) { centrer = false; boutonPosition(); repereMoi?.remove(); repereMoi = null; $('suivi').innerHTML = `<b>Hors du domaine</b>La position s’affichera à ${station.nom}`; return; }
  repereMoi ??= carte.repere('moi').setLngLat(pos).addTo(carte.map);
  repereMoi.setLngLat(pos);
  const enRoute = c.heading != null && !Number.isNaN(c.heading) && c.speed > 1;
  repereMoi.getElement().classList.toggle('cap', enRoute); if (enRoute) repereMoi.setRotation(c.heading);
  if (centrer) carte.map.easeTo({ center: pos, zoom: premier ? 15.5 : carte.map.getZoom(), offset: [0, -hauteur() / 2], duration: premier ? 1200 : 600 });
  let ici = null; for (const p of station.pistes) for (const t of [p.trace, ...p.variantes]) { const r = plusProche(pos, t); if (r.d < Math.max(25, Math.min(45, c.accuracy)) && r.d < (ici?.d ?? Infinity)) ici = { ...r, p }; }
  const infos = `${nb(Math.round(altitude(...pos)), ' m')}${c.speed > 1 ? ` · ${Math.round(c.speed * 3.6)} km/h` : ''} · à ${Math.round(c.accuracy)} m près`;
  const e2 = plan.resultat && suivreParcours(pos), hors = plan.resultat && !e2;
  $('suivi').innerHTML = e2 ? `<b>${e2.genre === 'piste' ? 'Descendre ' + (e2.objet?.nom ?? 'la liaison') : 'Prendre ' + e2.objet.nom}</b>Étape ${plan.etape + 1} sur ${plan.resultat.etapes.length} · ${infos}` : `<b>${ici ? ici.p.nom : 'Position'}</b>${hors ? 'Hors du parcours · ' : ici ? 'Piste ' + ici.p.couleur + ' · ' : ''}${infos}`;
}
/** Suit l'avancée sur le parcours. Renvoie l'étape en cours, ou null si l'on n'est pas sur l'itinéraire. */
function suivreParcours(pos) {
  const L = plan.resultat.etapes, avant = plan.etape, d = i => L[i] ? plusProche(pos, L[i].trace) : { d: Infinity, le: 0 };
  const ici = d(plan.etape);
  if (ici.d < 40) suivreParcours.le = Math.max(suivreParcours.le ?? 0, ici.le);
  if (d(plan.etape + 1).d < 30 && (suivreParcours.le ?? 0) > L[plan.etape].d * 0.6) plan.etape++;
  else if (ici.d > 60) { const i = L.findIndex((_, k) => k > plan.etape && d(k).d < 25); if (i < 0) return null; plan.etape = i; }   // étape sautée ou rejointe plus loin
  if (plan.etape !== avant) { suivreParcours.le = 0; carte.montrerParcours(L, plan.etape); if (vue === 'parcours' && !choix) garder(); }
  return L[plan.etape];
}
function placerToit(pos) { toit = pos; ecrire('toit', pos); repereToit ??= carte.repere('toit', ICONES.toit); repereToit.setLngLat(pos).addTo(carte.map); }

/* ---------- amis ---------- */
const MOI = lire('moi', null) ?? (() => { const i = nouvelleCle(); ecrire('moi', i); return i; })();
const JOURS = 7 * 86400e3, ENCRES = ['#6b3fa0', '#9c3a72', '#1c6b78', '#80531b', '#3d4ea8', '#5a6320'];
let groupe = lire('groupe', null), invitation = null, liaison = null, enLigne = false, envoi = 0, qrVisible = false, scanEchec = '';
const amis = new Map();
const html = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const encre = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return ENCRES[h % ENCRES.length]; };
const partage = () => !!groupe?.partage;
const lien = () => creerLien(location.origin + location.pathname, groupe.cle, groupe.titre);
const titreGroupe = () => groupe.titre || 'Groupe d’amis';
const ilya = t => { const m = Math.floor((Date.now() - t) / 60e3); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : 'il y a plus d’un jour'; };
const marquer = () => { document.querySelector('[data-vue=amis]').classList.toggle('partage', partage()); $('onglets').classList.toggle('partage', partage()); };
const enVue = a => a.pos && !a.hors && !a.pause && Date.now() - a.vu < 3 * 3600e3;
/** « En ligne » si l'appli de l'ami est ouverte ; l'âge de sa position est donné dès qu'elle date. */
const fraicheur = a => a.pause || Date.now() - a.vu > 30e3 ? ilya(a.t) : 'En ligne' + (Date.now() - a.t > 60e3 && !a.hors ? `, position d’${ilya(a.t)}` : '');

async function ouvrirGroupe() {
  ouvrirSalon();
  liaison = await rejoindreGroupe({
    cle: groupe.cle, moi: MOI, nom: groupe.nom,
    surBilan(b) {                                                                // les 7 derniers jours sont remplacés, une liste vide efface tout
      const lim = decaler(journal.jourDe(), -7), vieux = Object.entries(bilans[b.id]?.jours ?? {}).filter(([j]) => j <= lim);
      if (Object.keys(b.jours).length) bilans[b.id] = { nom: b.nom, jours: { ...Object.fromEntries(vieux), ...b.jours } }; else delete bilans[b.id];
      ecrire('bilans', bilans); if (vue === 'stats' && !choix) garder(); },
    surArrivee() { envoyerBilan(true); },
    surChat(c, de, nom) { salon?.entendu(c, de); salon?.recevoir(c, de, nom); },
    surLien(ok) { enLigne = ok; if (ok) { envoyerBilan(true); setTimeout(() => salon?.arriver(), 250); } if (vue === 'chat') majChat(); if (vue === 'amis' && !choix && !invitation) garder(); },
    surAmi(a) {
      const connu = amis.get(a.id);
      if (a.parti) { connu?.repere?.remove(); amis.delete(a.id); }
      else { if (!connu && Date.now() - a.t < 60e3) dire(`${a.nom} est dans le groupe`); amis.set(a.id, { ...a, repere: connu?.repere, nomRepere: connu?.nomRepere }); }
      dessinerAmis(); listerAmis();
    },
  });
  marquer(); if (partage()) ecouter(), boutonPosition(); else liaison.montrer({ s: 1, t: Date.now() });
}
/** Rafraîchit la liste au plus toutes les 2 s, jamais pendant un appui ou une sélection. */
let appui = false;
contenu.addEventListener('pointerdown', () => { appui = true; }); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => setTimeout(() => { appui = false; }, 60));
function listerAmis() {
  if (listerAmis.t) return;
  listerAmis.t = setTimeout(() => { listerAmis.t = 0; if (vue !== 'amis' || choix || invitation || !groupe || document.activeElement?.id === 'lien-groupe') return; appui ? listerAmis() : garder(); }, Math.max(150, 2000 - (Date.now() - (listerAmis.fait ?? 0))));
  listerAmis.fait = Date.now();
}
/** À l'arrêt, le téléphone peut ne plus rien envoyer : on lui redemande une position fraîche. */
function relancer() {
  if (veille == null || document.hidden || !partage() || relancer.enCours || (position && Date.now() - position.t < RELANCE)) return;
  relancer.enCours = true;
  navigator.geolocation.getCurrentPosition(p => { relancer.enCours = false; if (veille != null) recevoir(p); }, () => { relancer.enCours = false; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
}
function dessinerAmis() {
  for (const a of amis.values()) {
    if (!enVue(a)) { a.repere?.remove(); a.repere = null; continue; }
    if (a.repere && a.nomRepere !== a.nom) { a.repere.remove(); a.repere = null; }
    if (!a.repere) { a.repere = carte.repereAmi(a.nom, encre(a.id), () => carte.map.easeTo({ center: a.pos, zoom: Math.max(15, carte.map.getZoom()) })).setLngLat(a.pos).addTo(carte.map); a.nomRepere = a.nom; }
    a.repere.setLngLat(a.pos); a.repere.getElement().classList.toggle('ancien', Date.now() - a.vu > 10 * 60e3);
  }
}
const CADENCE = 10e3, RELANCE = 8e3;                                          // ms entre deux envois ; âge à partir duquel on redemande une position
/** Envoie sa position au groupe, toutes les 10 s, même à l'arrêt. Hors de la station, seul « hors du domaine » est transmis. */
function annoncer(vite = false) {
  if (!liaison || !partage() || !position || (!vite && Date.now() - envoi < CADENCE - 300)) return;
  envoi = Date.now();
  liaison.montrer(position.dedans ? { p: position.pos.map(x => Math.round(x * 1e5) / 1e5), t: position.t, e: envoi } : { h: 1, t: position.t, e: envoi });
}
function reglerPartage(oui) {
  groupe.partage = oui; ecrire('groupe', groupe); marquer();
  if (oui) { ecouter(); boutonPosition(); annoncer(true); } else liaison?.montrer({ s: 1, t: Date.now() });
}
async function entrer({ cle, titre }) {
  const nom = $('prenom').value.trim().slice(0, 14);
  if (!nom) { $('prenom').focus(); return dire('Indiquez votre prénom.'); }
  if (liaison) await quitterGroupe();
  ecrire('prenom', nom); groupe = { cle, titre, nom, partage: true, depuis: Date.now() }; ecrire('groupe', groupe); invitation = null;
  await ouvrirGroupe(); afficher();
}
async function quitterGroupe() { await liaison?.quitter(); liaison = null; enLigne = false; amis.forEach(a => a.repere?.remove()); amis.clear(); groupe = null; qrVisible = false; ecrire('groupe', null); salon = null; ecrire('chat', null); marquer(); marquerChat(); }
function endroit(a, seul = false) {
  if (a.pause) return 'Ne partage pas sa position';
  if (a.hors) return 'Hors du domaine';
  if (!a.pos) return 'Position inconnue';
  let ici = null; for (const p of station.pistes) for (const t of [p.trace, ...p.variantes]) { const { d } = plusProche(a.pos, t); if (d < 35 && d < (ici?.d ?? Infinity)) ici = { d, nom: p.nom }; }
  return `${ici ? ici.nom + ', ' : ''}${nb(Math.round(altitude(...a.pos)), ' m')}${!seul && position?.dedans ? `, à ${km(distance(position.pos, a.pos))} de vous` : ''}`;
}
function vueAmis() {
  const prenom = `<label>Votre prénom<input id="prenom" maxlength="14" autocomplete="given-name" value="${html(lire('prenom', ''))}"></label>`;
  const note = '<p class="note">Chaque groupe a sa propre clé secrète, tirée au hasard et contenue dans le lien. Sans ce lien, personne ne peut trouver le groupe ni lire les positions, même en connaissant son nom. Tout est chiffré sur votre téléphone, puis passe par deux relais publics gratuits. En dehors de la station, votre position n’est pas envoyée. La position part toutes les 10 secondes quand l’appli est à l’écran ou en mode poche, avec du réseau. Elle s’arrête si le téléphone est verrouillé.</p>';
  if (invitation) return `<h2 class="titre">Rejoindre « ${html(invitation.titre)} »</h2><p class="sous" style="margin:6px 0 16px">${groupe ? 'Vous quitterez « ${html(titreGroupe())} ». ' : ''}Vous verrez la position des membres dans la station, et ils verront la vôtre.</p><div class="formulaire">${prenom}<button class="action principale" type="button" data-f="rejoindre">Rejoindre et partager ma position</button><button class="action" type="button" data-f="refuser">Ne pas rejoindre</button></div>${note}`;
  if (!groupe) return `<h2 class="titre">Se retrouver entre amis</h2><p class="sous" style="margin:6px 0 16px">Créez un groupe, envoyez le lien ou montrez le QR code, et chacun apparaît sur la carte. Le mode poche se trouve ensuite dans le groupe.</p><div class="formulaire"><label>Nom du groupe<input id="titre-groupe" maxlength="24" placeholder="Isola entre amis" autocomplete="off"></label>${prenom}<button class="action principale" type="button" data-f="creer">Créer un groupe et partager ma position</button><p class="sous" style="margin-top:10px">Un ami a déjà un groupe ?</p><button class="action" type="button" data-f="scanner">Scanner son QR code</button>${scanEchec ? `<div id="echec-scan" class="alerte" role="alert"><p>${scanEchec}</p><p>Vous pouvez aussi prendre le QR code en photo, ou choisir une capture d’écran.</p><label class="action principale">Prendre une photo<input type="file" id="photo-qr" accept="image/*"></label></div>` : ''}<label>Ou collez son lien<input id="lien" placeholder="Collez-le ici" inputmode="url"></label><button class="action" type="button" data-f="coller">Ouvrir ce lien</button></div>${note}`;
  const l = [...amis.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return `<h2 class="titre">${html(titreGroupe())}</h2><p class="sous" style="margin:4px 0 14px">${enLigne ? 'Connecté' : 'Pas de connexion. Nouvel essai automatique.'}</p>
    <div class="actions"><button class="action principale" type="button" data-f="inviter">Envoyer le lien</button><button class="action" type="button" data-f="montrerqr" aria-pressed="${qrVisible}">QR code</button>${qrVisible ? `<div class="cadre-qr">${dessinerQr(lien())}<p>À scanner avec l’appareil photo du téléphone</p></div>` : ''}<label class="champ-lien">Lien secret du groupe<input id="lien-groupe" readonly value="${html(lien())}"></label><button class="action large" type="button" data-f="partager" aria-pressed="${partage()}">${partage() ? 'Position partagée' : 'Partager ma position'}</button></div>
    ${'<button class="action principale large" style="margin-top:10px" type="button" data-f="poche">Mettre le téléphone en poche</button><p class="note" style="margin-top:10px">Pour que vos amis continuent à vous voir : l’écran devient noir mais reste actif. Ne verrouillez pas le téléphone avec le bouton.</p>'}
    ${partage() && !position ? '<p class="sous" style="margin-top:12px">Recherche de votre position…</p>' : partage() && !position.dedans ? '<p class="sous" style="margin-top:12px">Vous êtes hors de la station : vos amis ne voient pas où vous êtes.</p>' : ''}
    <ul style="margin-top:14px">${l.map(a => `<li class="rang"><button type="button" data-f="ami" data-id="${html(a.id)}" ${enVue(a) ? '' : 'disabled'}><i class="rond" style="--a:${encre(a.id)}">${html([...a.nom][0].toUpperCase())}</i><span><b>${html(a.nom)}</b><span class="sous">${endroit(a)}</span><br><span class="sous">${fraicheur(a)}</span></span></button>${enVue(a) ? `<button class="puce" type="button" data-f="retrouver" data-id="${html(a.id)}">Y aller</button>` : ''}</li>`).join('') || '<li class="vide">Personne pour l’instant. Envoyez le lien ou montrez le QR code.</li>'}</ul>
    <button class="action large" style="margin-top:14px" type="button" data-f="quitter">Quitter le groupe</button>${note}`;
}

/* ---------- chat ---------- */
let salon = null, repereChat = null;
const PHRASES = ['J’arrive', 'On se retrouve où ?', 'Pause ?', 'Attendez-moi', 'Je suis en bas'];
$('phrases').innerHTML = PHRASES.map(p => `<button class="puce" type="button">${p}</button>`).join('');
function ouvrirSalon() {
  const garde = lire('chat', null);
  salon = new Salon({ moi: MOI, nom: groupe.nom, messages: garde?.cle === groupe.cle ? garde.liste : [], publier: c => liaison?.discuter(c), change({ neufs }) {
    ecrire('chat', { cle: groupe.cle, liste: salon.liste });
    if (vue === 'chat' && !choix && !document.hidden && !pocheActive()) lireChat();
    else if (neufs.length) { const m = neufs.at(-1); dire(neufs.length > 1 ? `${neufs.length} nouveaux messages` : `${m.n} : ${m.x || 'position partagée'}`); navigator.vibrate?.([120, 80, 120]); reveillerPoche(); }
    marquerChat(); majChat();
  } });
  marquerChat();
}
function marquerChat() { const n = salon?.nonLus ?? 0, b = document.querySelector('[data-vue=chat]'); if (n) b.dataset.non = n > 99 ? '99+' : n; else delete b.dataset.non; $('onglets').classList.toggle('nonlus', n > 0); b.setAttribute('aria-label', n ? `Chat, ${n} non lu${n > 1 ? 's' : ''}` : 'Chat'); }
const infoChat = () => { const n = salon?.nonLus ?? 0; return n ? `. ${n} message${n > 1 ? 's' : ''} non lu${n > 1 ? 's' : ''}` : ''; };
function lireChat() { if (salon?.nonLus) salon.toutLu(); }
const basDuFil = () => { if (vue === 'chat') contenu.scrollTop = contenu.scrollHeight; };
/** Redessine le fil, en restant en bas si l'on y était. */
function majChat() {
  if (vue !== 'chat' || choix || invitation) return;
  const bas = contenu.scrollHeight - contenu.scrollTop - contenu.clientHeight < 120, y = contenu.scrollTop;
  afficher(); if (bas) basDuFil(); else contenu.scrollTop = y;
}
function vueChat() {
  if (invitation) return vueAmis();
  if (!groupe) return '<h2 class="titre">Chat</h2><p class="sous" style="margin:6px 0 18px">Créez ou rejoignez un groupe pour discuter avec vos amis.</p><button class="action principale large" type="button" data-f="versamis">Ouvrir l’onglet Amis</button>';
  const l = salon?.liste ?? []; let jourVu = '', avant = null;
  const fil = l.map((m, i) => {
    const mien = m.a === MOI, j = journal.jourDe(m.t), suivant = l[i + 1], suite = avant && avant.a === m.a && m.t - avant.t < 300e3 && j === jourVu; let h = '';
    if (j !== jourVu) { jourVu = j; h += `<p class="date">${j === journal.jourDe() ? 'Aujourd’hui' : new Date(m.t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>`; }
    h += `<div class="bulle ${mien ? 'moi-meme' : ''} ${suite ? 'suite' : ''}" style="--a:${encre(m.a)}">${mien || suite ? '' : `<span class="auteur">${html(m.n)}</span>`}${m.x ? `<p>${html(m.x)}</p>` : ''}${m.p ? `<button type="button" data-f="lieuchat" data-i="${m.i}">Voir sur la carte</button>` : ''}</div>`;
    const fin = !suivant || suivant.a !== m.a || suivant.t - m.t >= 300e3, recu = Object.values(m.r ?? {});
    if (fin || (mien && !m.e)) h += `<p class="quand ${mien ? 'moi-meme' : ''}">${heure(m.t)}${mien ? !m.e ? ', en attente de réseau' : recu.length ? `, reçu par ${html(recu.length > 3 ? recu.length + ' amis' : recu.join(', '))}` : ', envoyé' : ''}</p>`;
    avant = m; return h;
  }).join('');
  return `<h2 class="titre">${html(titreGroupe())}</h2><p class="sous" style="margin-top:4px">${enLigne ? 'Connecté' : 'Pas de connexion. Vos messages partiront au retour du réseau.'}</p>${l.length ? `<div class="fil" role="log" aria-label="Messages">${fil}</div>` : '<p class="vide">Aucun message pour l’instant.<br>Tout est chiffré et réservé aux membres du groupe.</p>'}`;
}
$('phrases').onclick = e => { const b = e.target.closest('button'); if (b) $('chat-texte').value = b.textContent; };
$('composeur').onsubmit = e => { e.preventDefault(); const c = $('chat-texte'); if (!salon || !c.value.trim()) return; salon.envoyer(c.value); c.value = ''; basDuFil(); };
$('chat-envoyer').onpointerdown = e => e.preventDefault();                          // garde le clavier ouvert
$('chat-position').onclick = () => {
  if (!position) { if (veille == null) localiser(); return dire('Recherche de votre position… Réessayez dans un instant.'); }
  if (!position.dedans) return dire('Vous êtes hors de la station : position non envoyée.');
  salon?.envoyer('Je suis ici : ' + endroit({ pos: position.pos }, true), position.pos.map(x => Math.round(x * 1e5) / 1e5)); basDuFil();
};
{
  const clavier = () => { const v = window.visualViewport; document.documentElement.style.setProperty('--clavier', v ? Math.max(0, Math.round(innerHeight - v.height - v.offsetTop)) + 'px' : '0px'); };
  $('chat-texte').onfocus = () => { document.body.classList.add('saisie-en-cours'); clavier(); setTimeout(basDuFil, 350); };
  $('chat-texte').onblur = () => setTimeout(() => { if (document.activeElement !== $('chat-texte')) document.body.classList.remove('saisie-en-cours'); }, 120);
  window.visualViewport?.addEventListener('resize', () => { if (document.body.classList.contains('saisie-en-cours')) { clavier(); setTimeout(basDuFil, 60); } });
}
setInterval(() => { if (enLigne) salon?.relancer(); }, 20e3);                        // messages dont aucun relais n'a encore renvoyé l'écho
document.addEventListener('visibilitychange', () => { if (!document.hidden && vue === 'chat') lireChat(); });

/* ---------- stats ---------- */
let enregistrer = lire('enregistrer', true), suiviActif = lire('suivi', '') === journal.jourDe(), prep = null, traceVue = '';
const bilans = lire('bilans', {}), cacheJours = new Map(), stats = { mode: 'jour', du: journal.jourDe(), au: journal.jourDe(), donnees: null, connus: [] };
const kmh = v => nb(Math.round(v * 3.6)), decaler = (j, n) => { const d = new Date(j + 'T12:00'); d.setDate(d.getDate() + n); return journal.jourDe(d.getTime()); };
const heure = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

async function analyserJour(j) {
  const trace = await journal.lireJour(j), c = cacheJours.get(j);
  if (c && c.n === trace.length) return c;
  prep ??= preparerAnalyse(station);
  const o = { jour: j, n: trace.length, trace, passages: analyser(prep, trace, altitude) }; cacheJours.set(j, o); return o;
}
async function chargerStats() {
  const demande = chargerStats.n = (chargerStats.n ?? 0) + 1;
  try {
    stats.connus = await journal.jours();
    const l = []; for (const j of stats.connus.filter(j => j >= stats.du && j <= stats.au)) l.push(await analyserJour(j));
    if (demande !== chargerStats.n) return;
    stats.donnees = { jours: l, total: totaux(l.flatMap(x => x.passages)) };
  } catch { stats.donnees = { jours: [], total: totaux([]), erreur: true }; }
  if (vue === 'stats' && !choix) garder();
}
/** Coche les pistes reconnues aujourd'hui et tient les amis au courant. */
async function suivreJournee() {
  try {
    const { passages } = await analyserJour(journal.jourDe()), vu = lire('cochees', 0), neufs = passages.filter(p => p.genre === 'piste' && p.compte && p.debut > vu && Date.now() - p.fin > 30e3);
    if (neufs.length) { neufs.forEach(p => faites.add(p.id)); ecrire('faites', [...faites]); ecrire('cochees', Math.max(...neufs.map(p => p.debut))); redessiner(); }
  } catch { /* stockage refusé */ }
  envoyerBilan();
}
async function envoyerBilan(force = false) {
  if (!liaison || !groupe?.bilan) return;
  const auj = journal.jourDe(), jours = {};
  try { for (const j of (await journal.jours()).filter(j => j > decaler(auj, -7))) { const t = totaux((await analyserJour(j)).passages); if (t.pistes.length) jours[j] = { p: Object.fromEntries(t.pistes.map(p => [p.id, p.passages.map(x => Math.round(x.debut / 1000))])), d: t.distance, z: t.denivele }; } } catch { return; }
  const k = JSON.stringify(jours); if ((!force && k === envoyerBilan.k) || (force && Date.now() - (envoyerBilan.t ?? 0) < 2000)) return;
  envoyerBilan.k = k; envoyerBilan.t = Date.now(); liaison?.comparer(jours);
}
function demarrerSuivi() {
  enregistrer = true; suiviActif = true; ecrire('enregistrer', true); ecrire('suivi', journal.jourDe());
  navigator.storage?.persist?.().catch(() => { }); ecouter(); boutonPosition();
}
function arreterSuivi() {
  suiviActif = enregistrer = false; ecrire('suivi', ''); ecrire('enregistrer', false); journal.vider().catch(() => { }).finally(suivreJournee);
  if (!partage() && veille != null) { navigator.geolocation.clearWatch(veille); veille = null; centrer = false; position = null; repereMoi?.remove(); repereMoi = null; $('suivi').hidden = true; boutonPosition(); }
}
const morceaux = t => { const r = []; let a = null; for (const p of t) { if (p[4] > 45) continue; if (!a || p[0] - a > 150e3) r.push([]); r.at(-1).push([p[1], p[2], Math.round(altitude(p[1], p[2]))]); a = p[0]; } return r; };

function vueStats() {
  const S = stats, D = S.donnees, T = D?.total, auj = journal.jourDe(), enCours = enregistrer && veille != null;
  const plusieurs = S.du !== S.au, nomPiste = id => objets.get(id)?.nom ?? id;
  const choixDates = S.mode === 'jour'
    ? `<div class="dates jour"><button class="rondelle" type="button" data-f="veille" aria-label="Jour précédent"><svg viewBox="0 0 24 24"><path d="M14.500 6l-6 6 6 6"/></svg></button><input type="date" id="stats-jour" aria-label="Jour" max="${auj}" value="${S.du}"><button class="rondelle" type="button" data-f="lendemain" aria-label="Jour suivant" ${S.du >= auj ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M9.500 6l6 6-6 6"/></svg></button></div>`
    : `<div class="dates"><label>Du<input type="date" id="stats-du" max="${auj}" value="${S.du}"></label><label>Au<input type="date" id="stats-au" max="${auj}" value="${S.au}"></label></div>`;
  const carteSuivi = `<div class="suivi ${enCours ? 'actif' : ''}"><p><b>${enCours ? 'Suivi en cours' : 'Suivi arrêté'}</b><br>${enCours ? (position ? position.dedans ? 'Vos descentes s’enregistrent sur ce téléphone.' : 'Vous êtes hors de la station : rien n’est enregistré.' : 'Recherche de votre position…') : 'Démarrez-le avant de skier pour reconnaître vos pistes et mesurer vos vitesses.'}</p>
    <div class="actions">${enCours ? '<button class="action principale" type="button" data-f="pochesuivi">Mettre en poche</button><button class="action" type="button" data-f="arretersuivi">Arrêter</button>' : '<button class="action principale large" type="button" data-f="demarrersuivi">Démarrer le suivi</button>'}</div></div>`;
  const grand = (t, v, u) => `<div><dt>${t}</dt><dd>${v}${u ? `<small>\u00a0${u}</small>` : ''}</dd></div>`;
  let corps;
  if (!D) corps = '<p class="vide">Lecture de vos journées…</p>';
  else if (D.erreur) corps = '<p class="vide">Ce navigateur refuse d’enregistrer des données. Quittez la navigation privée pour utiliser le suivi.</p>';
  else if (!T.descentes && !T.remontees) corps = `<p class="vide">Aucune descente ${plusieurs ? 'sur cette période' : S.du === auj ? 'aujourd’hui' : 'ce jour-là'}.${S.connus.length && !S.connus.some(j => j >= S.du && j <= S.au) ? `<br><button class="lien" type="button" data-f="statsjour" data-j="${S.connus.at(-1)}">Voir votre dernière journée</button>` : ''}</p>`;
  else {
    const J = D.jours, trace = J[0], total = J.reduce((a, j) => { for (let i = 1; i < j.trace.length; i++) { const d = j.trace[i][0] - j.trace[i - 1][0]; if (d < 150e3) a += d / 1000; } return a; }, 0), pause = Math.max(0, total - T.tempsSki - T.tempsRemontee);
    const P = D.jours.flatMap(j => j.passages).filter(p => p.genre === 'piste' && p.compte), rapide = P.reduce((m, p) => !m || p.vmax > m.vmax ? p : m, null), longue = P.reduce((m, p) => !m || p.d > m.d ? p : m, null);
    const parts = NIVEAUX.map(c => [c, T.pistes.filter(p => objets.get(p.id)?.couleur === c).reduce((a, p) => a + p.fois, 0)]).filter(x => x[1]);
    corps = `<dl class="grands">${grand('Descentes', T.descentes)}${grand('Dénivelé descendu', nb(T.denivele), 'm')}${grand('Distance à ski', nb(Math.round(T.distance / 100) / 10), 'km')}${grand('Remontées', T.remontees)}${grand('Vitesse moyenne', kmh(T.vmoy), 'km/h')}${grand('Vitesse max', kmh(T.vmax), 'km/h')}</dl>
    ${!plusieurs && trace ? `<section class="bloc"><h3>Votre journée</h3>${courbeJour(trace.trace, trace.passages, altitude, id => TEINTES[objets.get(id)?.couleur] ?? '#596277')}</section>` : J.length > 1 ? `<section class="bloc"><h3>Dénivelé par jour</h3>${barresJours(J.map(j => ({ jour: j.jour, denivele: totaux(j.passages).denivele })))}</section>` : ''}
    <section class="bloc"><h3>Temps</h3><div class="tempsbarre"><i style="flex:${T.tempsSki};background:var(--encre)"></i><i style="flex:${T.tempsRemontee};background:#8f98bd"></i><i style="flex:${pause};background:var(--filet)"></i></div><div class="legende"><span><i style="background:var(--encre)"></i>À ski ${duree(T.tempsSki)}</span><span><i style="background:#8f98bd"></i>En remontée ${duree(T.tempsRemontee)}</span>${pause > 60 ? `<span><i style="background:#c3cad8"></i>Attente et pauses ${duree(pause)}</span>` : ''}</div></section>
    <section class="bloc"><h3>Pistes, ${T.pistes.length} sur ${station.pistes.length}</h3><div class="legende" style="margin:0 0 8px">${parts.map(([c, n]) => `<span class="${c}"><i style="background:var(--c)"></i>${n} ${c}${n > 1 ? 's' : ''}</span>`).join('')}</div>
      ${T.pistes.map(p => `<details class="passages ${objets.get(p.id)?.couleur ?? ''}" data-id="${p.id}"><summary><i class="jalon"></i><span><b>${nomPiste(p.id)}</b><span class="sous">Moyenne ${kmh(p.vmoy)} km/h, max ${kmh(p.vmax)} km/h</span></span><span class="fois" aria-label="${p.fois} fois">×\u202f${p.fois}</span></summary><ol>${p.passages.map(x => `<li><span>${plusieurs ? new Date(x.debut).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' ' : ''}${heure(x.debut)}, ${duree((x.fin - x.debut) / 1000)}</span><span>moy. ${kmh(x.vmoy)}, max ${kmh(x.vmax)} km/h</span></li>`).join('')}</ol></details>`).join('')}</section>
    ${rapide ? `<section class="bloc"><h3>À retenir</h3><ul><li class="sous">Pointe à <b>${kmh(rapide.vmax)} km/h</b> sur ${nomPiste(rapide.id)}, à ${heure(rapide.debut)}</li><li class="sous">Plus longue descente : <b>${km(longue.d)}</b> sur ${nomPiste(longue.id)}</li><li class="sous">Piste préférée : <b>${nomPiste(T.pistes[0].id)}</b>, ${T.pistes[0].fois} fois</li></ul></section>` : ''}
    ${T.engins.length ? `<section class="bloc"><h3>Remontées</h3><ul>${T.engins.map(e => `<li class="rang"><button type="button" data-f="voir" data-id="${e.id}">${marque(objets.get(e.id))}<span><b>${nomPiste(e.id)}</b><span class="sous">${objets.get(e.id).type}</span></span></button><span class="fois">×\u202f${e.fois}</span></li>`).join('')}</ul></section>` : ''}`;
  }
  return `<h2 class="titre" style="margin-bottom:14px">Statistiques</h2>${segments('statsmode', [['jour', 'Un jour'], ['periode', 'Entre deux dates']], S.mode)}${choixDates}${S.au >= auj ? carteSuivi : ''}${corps}${statsAmis()}
    ${D?.jours.some(j => j.n) ? `<div class="actions"><button class="action" type="button" data-f="voirtrace">${traceVue === S.du + S.au ? 'Masquer ma trace' : 'Voir ma trace'}</button><button class="action" type="button" data-f="gpxtrace">Fichier GPX</button><button class="action large" type="button" data-f="supprimerstats">Supprimer ${plusieurs ? 'ces journées' : 'cette journée'}</button></div>` : ''}
    <p class="note">Une piste compte quand vous en avez descendu au moins la moitié, ou 600 m. La moyenne ne compte pas les arrêts. Les vitesses viennent du GPS et peuvent varier de quelques km/h. Le suivi demande l’appli ouverte ou en mode poche. Vos traces restent sur ce téléphone.</p>`;
}
function statsAmis() {
  const S = stats, dansPeriode = j => Object.entries(j ?? {}).filter(([d]) => d >= S.du && d <= S.au);
  if (!groupe) return '<section class="bloc"><h3>Avec vos amis</h3><p class="sous">Rejoignez un groupe dans l’onglet Amis pour voir vos pistes en commun.</p></section>';
  if (!groupe.bilan) return '<section class="bloc"><h3>Avec vos amis</h3><p class="sous" style="margin-bottom:12px">Chaque ami qui accepte envoie au groupe la liste de ses pistes des 7 derniers jours avec les heures, sa distance et son dénivelé. Ni la trace ni les vitesses ne sont envoyées.</p><button class="action large" type="button" data-f="comparer">Comparer avec mes amis</button></section>';
  const moi = {}; for (const j of S.donnees?.jours ?? []) for (const p of j.passages) if (p.genre === 'piste' && p.compte) (moi[p.id] ??= []).push(Math.round(p.debut / 1000));
  const l = Object.entries(bilans).filter(([id]) => id !== MOI).map(([id, b]) => { const lui = {}; let d = 0, z = 0, n = 0; for (const [, v] of dansPeriode(b.jours)) { d += v.d; z += v.z; for (const [p, h] of Object.entries(v.p)) { (lui[p] ??= []).push(...h); n += h.length; } } return { id, nom: b.nom, d, z, n, commun: enCommun(moi, lui) }; }).filter(x => x.n).sort((a, b) => b.commun.length - a.commun.length);
  return `<section class="bloc"><h3>Avec vos amis</h3>${l.map(a => { const e = a.commun.reduce((s, c) => s + c.ensemble, 0); return `<details class="passages" data-id="${html(a.id)}"><summary><i class="rond" style="--a:${encre(a.id)}">${html([...a.nom][0].toUpperCase())}</i><span><b>${html(a.nom)}</b><span class="sous">${a.n} descente${a.n > 1 ? 's' : ''}, ${nb(Math.round(a.z), ' m')} de dénivelé${e ? `, ${e} ensemble` : ''}</span></span><span class="fois" aria-label="${a.commun.length} pistes en commun">${a.commun.length}</span></summary><ol>${a.commun.map(c => `<li><span>${html(objets.get(c.id)?.nom ?? c.id)}</span><span>vous ×${c.moi}, ${html(a.nom)} ×${c.lui}${c.ensemble ? `, ensemble ×${c.ensemble}` : ''}</span></li>`).join('') || '<li>Aucune piste en commun pour l’instant</li>'}</ol></details>`; }).join('') || '<p class="sous">Rien à comparer sur ces dates. Vos amis doivent aussi toucher « Comparer avec mes amis ».</p>'}${l.length ? '<p class="sous" style="margin-top:10px">Le nombre à droite compte vos pistes en commun. « Ensemble » : départs à moins de 3 minutes.</p>' : ''}<button class="action large" style="margin-top:12px" type="button" data-f="comparer">Ne plus envoyer ma liste</button></section>`;
}

/* ---------- commandes ---------- */
const basculer = (s, k, nom) => { s.has(k) ? s.delete(k) : s.add(k); ecrire(nom, [...s]); };
const actions = {
  fermer, voir: b => choisir(b.dataset.id),
  yaller() { plan.mode = 'aller'; plan.vers = choix.id; if (position) plan.de = 'moi'; plan.resultat = null; carte.montrerParcours(null); aller('parcours'); calculer(); },
  faite() { basculer(faites, choix.id, 'faites'); redessiner(); garder(); }, favori() { basculer(favoris, choix.id, 'favoris'); redessiner(); garder(); },
  gpx() { telecharger('Isola 2000 - ' + choix.nom, choix.trace); dire('Fichier GPX enregistré'); },
  cocher(b) { basculer(faites, b.dataset.id, 'faites'); redessiner(); garder(); },
  remouvertes() { filtre.remOuvertes = !filtre.remOuvertes; garder(); },
  genre(b) { filtre.genre = b.dataset.v; afficher(); }, ouvertes() { filtre.ouvertes = !filtre.ouvertes; filtrer(); }, reste() { filtre.reste = !filtre.reste; filtrer(); }, favoris() { filtre.favoris = !filtre.favoris; filtrer(); },
  couleur(b) { const c = NIVEAUX.find(n => b.classList.contains(n)); filtre.couleurs.has(c) ? filtre.couleurs.delete(c) : filtre.couleurs.add(c); filtrer(); },
 damees() { filtre.damees = !filtre.damees; filtrer(); }, effacerfiltre() { viderFiltre(); garder(); },
  mode(b) { plan.mode = b.dataset.v; plan.echec = ''; garder(); }, heures(b) { plan.heures = +b.dataset.v; garder(); }, niveau(b) { plan.niveau = b.dataset.v; garder(); },
  sansteleski() { plan.sansTeleski = !plan.sansTeleski; garder(); }, ouvert() { plan.ouvert = !plan.ouvert; garder(); }, calculer,
  effacer() { plan.resultat = null; carte.montrerParcours(null); cran('haut'); afficher(); },
  etape(b) { plan.etape = +b.dataset.i; suivreParcours.le = 0; const e = plan.resultat.etapes[plan.etape]; carte.montrerParcours(plan.resultat.etapes, plan.etape); cran('bas'); carte.cadrer([e.trace], hauteur()); garder(); },
  cadrer() { cran('bas'); carte.cadrer(plan.resultat.etapes.map(e => e.trace), hauteur()); },
  gpxparcours() { telecharger('Isola 2000 - parcours', plan.resultat.etapes.flatMap(e => e.trace)); dire('Fichier GPX enregistré'); },
  actualiser() { dire('Lecture du bulletin…'); actualiser().then(() => dire(erreurBulletin ? 'Bulletin indisponible. Réessayez avec du réseau.' : 'Bulletin à jour')); },
  creer() { const titre = nettoyerNom($('titre-groupe').value); if (!titre) { $('titre-groupe').focus(); return dire('Donnez un nom au groupe.'); } entrer({ cle: nouvelleCle(), titre }); }, rejoindre() { entrer(invitation); }, refuser() { invitation = null; afficher(); },
  coller() { const c = lireLien($('lien').value); if (!c) return dire('Ce lien n’est pas une invitation SkiStations.'); invitation = c; afficher(); },
  montrerqr() { qrVisible = !qrVisible; if (qrVisible) cran('haut'); garder(); },
  async scanner() {
    scanEchec = '';
    try { const c = await scanner(lireLien); if (c) { invitation = c; aller('amis'); } }
    catch (e) {
      scanEchec = e.name === 'NotAllowedError' ? 'L’accès à l’appareil photo est bloqué. Touchez l’icône à gauche de l’adresse, puis Autorisations, et autorisez l’appareil photo.' : e.name === 'NotReadableError' ? 'L’appareil photo est utilisé par une autre application. Fermez-la, puis réessayez.' : `L’appareil photo ne s’ouvre pas ici${/; wv\)|FBAN|FBAV|Instagram|WhatsApp/.test(navigator.userAgent) ? '. Ouvrez la page dans Chrome plutôt que dans cette application' : ''} (${html(e.name ?? 'erreur')}).`;
      garder(); $('echec-scan')?.scrollIntoView({ block: 'center' });
    }
  },
  async inviter() { const d = { title: 'SkiStations', text: `${groupe.nom} vous invite dans le groupe « ${titreGroupe()} » sur la carte des pistes :`, url: lien() }; try { if (navigator.share) return await navigator.share(d); await navigator.clipboard.writeText(d.url); dire('Lien copié. Collez-le dans un message.'); } catch (e) { if (e.name !== 'AbortError') prompt('Copiez ce lien :', d.url); } },
  versamis() { aller('amis'); },
  lieuchat(b) { const m = salon.par.get(b.dataset.i); if (!m?.p) return; centrer = false; boutonPosition(); aller('carte'); repereChat?.remove(); repereChat = carte.repereAmi(m.a === MOI ? 'Vous, ' + heure(m.t) : `${m.n}, ${heure(m.t)}`, encre(m.a), () => { repereChat.remove(); repereChat = null; }).setLngLat(m.p).addTo(carte.map); carte.map.easeTo({ center: m.p, zoom: Math.max(15.2, carte.map.getZoom()) }); dire('Touchez l’étiquette pour la retirer.'); },
  statsmode(b) { stats.mode = b.dataset.v; if (stats.mode === 'jour') stats.du = stats.au; else stats.du = decaler(stats.au, -6); stats.donnees = null; garder(); chargerStats(); },
  veille() { stats.du = stats.au = decaler(stats.du, -1); stats.donnees = null; garder(); chargerStats(); }, lendemain() { stats.du = stats.au = decaler(stats.du, 1); stats.donnees = null; garder(); chargerStats(); },
  statsjour(b) { stats.mode = 'jour'; stats.du = stats.au = b.dataset.j; stats.donnees = null; garder(); contenu.scrollTop = 0; chargerStats(); },
  demarrersuivi() { demarrerSuivi(); garder(); }, arretersuivi() { arreterSuivi(); garder(); setTimeout(chargerStats, 400); dire('Suivi arrêté, journée enregistrée'); },
  async pochesuivi() {
    if (!pochePossible()) return dire('Ce navigateur ne sait pas garder l’écran allumé. Ouvrez la page dans Chrome, ou dans Safari sur iPhone.');
    try { await entrerPoche(() => veille == null ? 'GPS refusé : autorisez la position dans le navigateur' : !position ? 'Recherche de votre position…' : !position.dedans ? 'Hors du domaine : rien n’est enregistré' : `Suivi en cours, position d’il y a ${Math.max(0, Math.round((Date.now() - position.t) / 1000))} s${infoChat()}`, () => { if (vue === 'stats') chargerStats(); }); }
    catch { dire('L’écran ne peut pas rester allumé. Désactivez l’économie d’énergie, puis réessayez.'); }
  },
  comparer() { groupe.bilan = !groupe.bilan; ecrire('groupe', groupe); if (groupe.bilan) envoyerBilan(true); else { liaison?.comparer({}); envoyerBilan.k = null; } garder(); },
  voirtrace() { const k = stats.du + stats.au; if (traceVue === k) { traceVue = ''; carte.montrerTrace(null); return garder(); } const m = stats.donnees.jours.flatMap(j => morceaux(j.trace)).filter(x => x.length > 1); if (!m.length) return dire('Trace trop courte'); traceVue = k; carte.montrerTrace(m); aller('carte'); carte.cadrer(m, 0); },
  gpxtrace() { telecharger(`${station.nom} - ${stats.du}${stats.du !== stats.au ? ' au ' + stats.au : ''}`, stats.donnees.jours.flatMap(j => morceaux(j.trace)).flat()); dire('Fichier GPX enregistré'); },
  async supprimerstats() {
    const l = stats.donnees.jours.map(j => j.jour); if (!confirm(l.length > 1 ? `Supprimer définitivement ${l.length} journées ?` : 'Supprimer définitivement cette journée ?')) return;
    await journal.supprimer(l); l.forEach(j => cacheJours.delete(j)); traceVue = ''; carte.montrerTrace(null); await chargerStats(); envoyerBilan(true); dire('Supprimé');
  },
  async poche() {
    if (!pochePossible()) return dire('Ce navigateur ne sait pas garder l’écran allumé. Ouvrez la page dans Chrome, ou dans Safari sur iPhone.');
    if (!partage()) reglerPartage(true); else if (veille == null) ecouter();
    try { await entrerPoche(() => veille == null ? 'GPS refusé : autorisez la position dans le navigateur' : !position ? 'Recherche de votre position…' : !position.dedans ? 'Hors du domaine : position non envoyée' : !enLigne ? 'Pas de réseau, envoi en attente' : `Position envoyée il y a ${Math.max(0, Math.round((Date.now() - envoi) / 1000))} s${infoChat()}`, () => { if (vue === 'amis' && !choix) garder(); }); }
    catch { dire('L’écran ne peut pas rester allumé. Désactivez l’économie d’énergie, puis réessayez.'); }
  },
  partager() { reglerPartage(!partage()); garder(); }, async quitter() { await quitterGroupe(); afficher(); dire('Vous avez quitté le groupe'); },
  ami(b) { const a = amis.get(b.dataset.id); centrer = false; boutonPosition(); aller('carte'); carte.map.easeTo({ center: a.pos, zoom: Math.max(15, carte.map.getZoom()) }); },
  retrouver(b) { plan.mode = 'aller'; plan.vers = 'ami:' + b.dataset.id; if (position?.dedans) plan.de = 'moi'; aller('parcours'); calculer(); },
  poser() { poserToit = true; aller('carte'); dire('Touchez la carte à l’endroit de votre hébergement.'); },
};
function garder() { const ouverts = new Set([...contenu.querySelectorAll('details[open]')].map(d => d.dataset.id)); const y = contenu.scrollTop, x = [...contenu.querySelectorAll('.defile')].map(d => d.scrollLeft); afficher(); contenu.scrollTop = y; contenu.querySelectorAll('.defile').forEach((d, i) => { d.scrollLeft = x[i] ?? 0; }); contenu.querySelectorAll('details').forEach(d => { if (ouverts.has(d.dataset.id)) d.open = true; }); }
contenu.onclick = e => { const b = e.target.closest('[data-f]'); if (b) actions[b.dataset.f]?.(b); };
contenu.addEventListener('focusin', e => {
  if (e.target.id === 'recherche' && vue === 'filtre') { cran('haut'); setTimeout(() => { const b = contenu.querySelector('.barre-liste'); if (b) contenu.scrollTop += b.getBoundingClientRect().top - contenu.getBoundingClientRect().top; }, 360); }
  if (e.target.id === 'lien-groupe') e.target.select(); });
contenu.oninput = e => {
  if (e.target.dataset.regle) glisserBorne(e.target);
  if (e.target.id === 'recherche') { if (filtre.genre === 'pistes') { filtre.texte = e.target.value; filtrer(false); } else { filtre.texteRemontees = e.target.value; $('liste').innerHTML = lignesListe(); compter(); } } };
contenu.onchange = async e => { const { id, value } = e.target;
  if (id.startsWith('stats-')) {
    if (!value) return garder();
    const auj = journal.jourDe(), v = value > auj ? auj : value;
    if (id === 'stats-jour') stats.du = stats.au = v; else if (id === 'stats-du') { stats.du = v; if (stats.au < v) stats.au = v; } else { stats.au = v; if (stats.du > v) stats.du = v; }
    stats.donnees = null; garder(); return chargerStats();
  }
  if (id === 'photo-qr') { const f = e.target.files[0]; if (!f) return; const c = lireLien(await lirePhoto(f).catch(() => null)); if (!c) return dire('Aucune invitation trouvée sur cette photo. Reprenez-la de plus près.'); scanEchec = ''; invitation = c; return aller('amis'); }
  if (id === 'tri') { filtre.tri = value; $('liste').innerHTML = lignesListe(); } if (id === 'de' || id === 'vers') { plan[id] = value; if (value === 'moi' && !position && veille == null) localiser(); } };
for (const [bouton, bloc, nom] of [['b-reduire-menu', 'onglets', 'le menu'], ['b-reduire-outils', 'outils', 'les outils']]) {
  const regler = r => { $(bloc).classList.toggle('reduit', r); $(bouton).setAttribute('aria-expanded', !r); $(bouton).setAttribute('aria-label', (r ? 'Rouvrir ' : 'Réduire ') + nom); };
  regler(lire('reduit.' + bloc, false));
  $(bouton).onclick = e => { e.stopPropagation(); const r = !$(bloc).classList.contains('reduit'); regler(r); ecrire('reduit.' + bloc, r); };
}
$('onglets').onclick = e => { const b = e.target.closest('button[data-vue]'); if (!b) return; if (b.dataset.vue === vue && !choix && vue !== 'carte') return aller('carte'); choix = null; carte.choisir(null); aller(b.dataset.vue); };
$('etat-domaine').onclick = () => { choix = null; carte.choisir(null); aller('neige'); };
$('b-position').onclick = localiser;
$('b-filtre').onclick = () => { if (vue === 'filtre') return aller('carte'); choix = null; aller('filtre'); };
$('b-nord').onclick = () => carte.versLeNord();
$('b-domaine').onclick = () => { centrer = false; boutonPosition(); carte.cadrer(null, hauteur()); };
$('b-relief').onclick = e => { const oui = !carte.relief; carte.basculerRelief(oui); e.currentTarget.setAttribute('aria-pressed', oui); };
addEventListener('resize', () => feuille.dataset.cran !== 'ferme' && cran(feuille.dataset.cran));

/* ---------- démarrage ---------- */
async function demarrer() {
  const [s, fond] = await Promise.all([json(`data/${STATION}.json`), json(`data/${STATION}-fond.json`), ...['600 20px Jost', '600 16px "Instrument Sans"'].map(f => document.fonts.load(f, 'Éa'))]);
  station = s; objets = new Map([...s.pistes, ...s.remontees].map(o => [o.id, o]));
  $('nom-station').textContent = s.nom;
  altitude = await preparerRelief(s);
  carte = new CarteStation(s, fond);
  bulletin = lire('bulletin', null); meteo = lire('meteo', null);
  resumer();
  graphe = construireGraphe(s);
  await carte.pret;
  redessiner();
  carte.toucher((id, pos) => { if (poserToit) { poserToit = false; placerToit(pos); return dire('Hébergement placé'); } if (id) choisir(id, false); else if (choix) fermer(); });
  const orienter = () => {
    const b = carte.map.getBearing(), cap = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(((b % 360) + 360) % 360 / 45) % 8];
    $('boussole').style.transform = `rotate(${-b}deg)`; $('b-nord').setAttribute('aria-label', cap === 'nord' ? 'Carte orientée au nord' : `Haut de la carte : ${cap}. Orienter au nord`);
  };
  carte.map.on('rotate', orienter); orienter();
  carte.map.on('dragstart', () => { if (centrer) { centrer = false; boutonPosition(); } });
  if (toit) placerToit(toit);
  document.body.dataset.pret = 'oui';
  const inviter = () => { const c = lireLien(location.hash); if (!c) return; history.replaceState(null, '', location.pathname + location.search); if (c.cle === groupe?.cle) return aller('amis'); invitation = c; choix = null; carte.choisir(null); aller('amis'); };
  if (groupe && Date.now() - groupe.depuis > JOURS) { groupe = null; ecrire('groupe', null); }
  if (groupe) ouvrirGroupe();
  if (suiviActif) ecouter();
  setInterval(() => { if (veille != null && enregistrer) { suivreJournee(); if (vue === 'stats' && !choix && !appui && stats.au === journal.jourDe() && !contenu.contains(document.activeElement?.matches('input') ? document.activeElement : null)) chargerStats(); } }, 30e3);
  addEventListener('pagehide', () => journal.vider().catch(() => { }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) journal.vider().catch(() => { }); });
  inviter(); addEventListener('hashchange', inviter);
  setInterval(() => { if (!groupe) return; relancer(); annoncer(); }, 1000);
  setInterval(() => { if (groupe) { dessinerAmis(); listerAmis(); } }, 15e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) liaison?.reveiller(); });
  actualiser();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (bulletin?.lu ?? 0) > 15 * 60e3) actualiser(); });
  addEventListener('online', actualiser);
  if ('serviceWorker' in navigator) {
    // nouvelle version installée : on recharge tout de suite si l'appli vient de s'ouvrir, sinon dès qu'elle passe en arrière-plan
    const debut = Date.now(), ancienne = !!navigator.serviceWorker.controller; let recharge = false;
    const recharger = () => { if (!recharge) { recharge = true; location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!ancienne) return;
      if (Date.now() - debut < 20e3 && !choix && !invitation && vue === 'carte') recharger();
      else { dire('Mise à jour prête. Elle s’appliquera à la prochaine ouverture.'); document.addEventListener('visibilitychange', () => { if (document.hidden) recharger(); }); }
    });
    navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => { }); })).catch(() => { });
  }
}
demarrer().catch(e => { console.error(e); $('resume').textContent = 'Impossible de charger la carte. Rechargez la page.'; });
