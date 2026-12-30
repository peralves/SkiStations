import { CarteStation } from './carte.js';
import { preparerRelief } from './relief.js';
import { construireGraphe, itineraire, boucle, NIVEAUX } from './itineraire.js';
import { chargerBulletin, cle } from './bulletin.js';
import { chargerMeteo, ciel } from './meteo.js';
import { plusProche, distance } from './geo.js';
import { profil, legende } from './profil.js';
import { iconeRemontee } from './icones.js';
import { telecharger } from './gpx.js';
import { entrerPoche, pochePossible } from './poche.js';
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
const filtre = { genre: 'pistes', couleurs: new Set(), ouvertes: false, damees: false, reste: false, favoris: false, pente: 0, longueur: 0, tri: 'couleur', texte: '', texteRemontees: '' };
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
  contenu.scrollTop = 0; afficher();
}
function afficher() {
  contenu.innerHTML = choix ? fiche(choix) : { carte: () => '', pistes: vuePistes, parcours: vueParcours, neige: vueNeige, amis: vueAmis, filtre: vueFiltre }[vue]();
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
      + chiffres([['Longueur', km(o.longueur)], ['Dénivelé', nb(o.haut - o.bas, ' m')], ['Pente max', o.penteMax + ' %'], e.damee != null && ['Damée', e.damee ? 'Oui' : 'Non']])
      + `<div class="actions"><button class="action principale" type="button" data-f="yaller">Y aller</button><button class="action" type="button" data-f="faite" aria-pressed="${faites.has(o.id)}">${faites.has(o.id) ? 'Déjà faite' : 'Marquer faite'}</button><button class="action" type="button" data-f="favori" aria-pressed="${favoris.has(o.id)}">${favoris.has(o.id) ? 'Dans mes favoris' : 'Ajouter aux favoris'}</button><button class="action" type="button" data-f="gpx">Fichier GPX</button></div>`
      : chiffres([['Longueur', km(o.longueur)], ['Départ', nb(o.bas, ' m')], ['Arrivée', nb(o.haut, ' m')], o.places && ['Places', o.places], o.debit && ['Débit', nb(o.debit, '/h')]])
      + '<div class="actions"><button class="action principale large" type="button" data-f="yaller">Y aller</button></div>');
}

/* ---------- liste ---------- */
function rang(o, extra = '') {
  const piste = !!o.couleur, ferme = etat(o.id) === 'ferme';
  return `<li class="rang ${o.couleur ?? ''} ${ferme ? 'fermee' : ''}"><button type="button" data-f="voir" data-id="${o.id}">${marque(o)}<span><b>${o.nom}${favoris.has(o.id) ? ' ★' : ''}</b><span class="sous">${piste ? `${km(o.longueur)}, ${o.haut - o.bas} m de dénivelé, max ${o.penteMax} %` : `${o.type}${o.rapide ? ' rapide' : ''}, ${o.bas} à ${o.haut} m`}</span><br>${puceEtat(o.id)}</span></button>${extra}</li>`;
}
function listeFiltree() {
  if (filtre.genre === 'remontees') return station.remontees.filter(r => cle(r.nom).includes(cle(filtre.texteRemontees)) && (!filtre.remOuvertes || accessible(r.id))).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const tri = { couleur: (a, b) => NIVEAUX.indexOf(a.couleur) - NIVEAUX.indexOf(b.couleur) || a.nom.localeCompare(b.nom, 'fr'), nom: (a, b) => a.nom.localeCompare(b.nom, 'fr'), longueur: (a, b) => b.longueur - a.longueur, douce: (a, b) => a.penteMax - b.penteMax, raide: (a, b) => b.penteMax - a.penteMax }[filtre.tri];
  return retenues().sort(tri);
}
/** Une piste passe-t-elle le filtre en cours ? Sert à la liste et à la carte. */
const passe = p => cle(p.nom).includes(cle(filtre.texte)) && (!filtre.couleurs.size || filtre.couleurs.has(p.couleur)) && (!filtre.ouvertes || accessible(p.id)) && (!filtre.damees || (!perime() && bulletin.etats[p.id]?.damee === true))
  && (!filtre.reste || !faites.has(p.id)) && (!filtre.favoris || favoris.has(p.id)) && (!filtre.pente || p.penteMax <= filtre.pente) && (!filtre.longueur || p.longueur >= filtre.longueur);
const filtreActif = () => !!(cle(filtre.texte) || filtre.couleurs.size || filtre.ouvertes || filtre.damees || filtre.reste || filtre.favoris || filtre.pente || filtre.longueur);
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
function viderFiltre() { filtre.couleurs.clear(); Object.assign(filtre, { ouvertes: false, damees: false, reste: false, favoris: false, pente: 0, longueur: 0, texte: '' }); redessiner(); }
const compter = () => contenu.querySelectorAll('.compte-filtre').forEach(c => { c.innerHTML = texteCompte(); });
/** « 12 / 44 pistes » : ce que montre la liste, sur le total. */
const texteCompte = () => { const P = filtre.genre === 'pistes'; return `<b>${listeFiltree().length}</b> / ${station[filtre.genre].length} ${P ? 'pistes' : 'remontées'}`; };
const pucesCouleur = () => NIVEAUX.map(c => puce('couleur', c[0].toUpperCase() + c.slice(1) + 's', filtre.couleurs.has(c), 'couleur ' + c)).join('');
const pucesEtat = () => puce('ouvertes', 'Ouvertes', filtre.ouvertes) + puce('damees', 'Damées', filtre.damees) + puce('reste', 'À faire', filtre.reste) + puce('favoris', 'Favoris', filtre.favoris);
const texteLongueur = m => m ? 'au moins ' + km(m) : 'toutes';
function curseurLongueur() {
  const max = Math.floor(Math.max(...station.pistes.map(p => p.longueur)) / 100) * 100, v = filtre.longueur;
  return `<label class="curseur"><span>Longueur<output id="valeur-longueur">${texteLongueur(v)}</output></span><input type="range" id="longueur" min="0" max="${max}" step="100" value="${v}" aria-valuetext="${texteLongueur(v)}" style="--p:${v / max * 100}%"></label>`;
}
function vueFiltre() {
  filtre.genre = 'pistes';
  return `<div class="entete"><div><h2 class="compte">Filtrer les pistes</h2><p class="compte-filtre" aria-live="polite">${texteCompte()}</p></div><button class="fermer" type="button" data-f="fermer" aria-label="Fermer le filtre">${ICONES.croix}</button></div>
    <div class="formulaire"><div class="ligne defile">${pucesCouleur()}</div><div class="ligne defile">${pucesEtat()}</div>
    <div class="champ">Pente la plus forte${segments('pente', [[0, 'Toutes'], [30, '≤ 30 %'], [40, '≤ 40 %'], [50, '≤ 50 %']], filtre.pente)}</div>
    ${curseurLongueur()}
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
  if (veille != null && partage()) { centrer = false; dire('Carte libre. Vos amis voient toujours votre position.'); return boutonPosition(); }   // le partage s'arrête seulement depuis l'onglet Amis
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
  liaison = await rejoindreGroupe({
    cle: groupe.cle, moi: MOI, nom: groupe.nom,
    surLien(ok) { enLigne = ok; if (vue === 'amis' && !choix && !invitation) garder(); },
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
async function quitterGroupe() { await liaison?.quitter(); liaison = null; enLigne = false; amis.forEach(a => a.repere?.remove()); amis.clear(); groupe = null; qrVisible = false; ecrire('groupe', null); marquer(); }
function endroit(a) {
  if (a.pause) return 'Ne partage pas sa position';
  if (a.hors) return 'Hors du domaine';
  if (!a.pos) return 'Position inconnue';
  let ici = null; for (const p of station.pistes) for (const t of [p.trace, ...p.variantes]) { const { d } = plusProche(a.pos, t); if (d < 35 && d < (ici?.d ?? Infinity)) ici = { d, nom: p.nom }; }
  return `${ici ? ici.nom + ', ' : ''}${nb(Math.round(altitude(...a.pos)), ' m')}${position?.dedans ? `, à ${km(distance(position.pos, a.pos))} de vous` : ''}`;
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
  pente(b) { filtre.pente = +b.dataset.v; filtrer(); }, damees() { filtre.damees = !filtre.damees; filtrer(); }, effacerfiltre() { viderFiltre(); garder(); },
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
  async poche() {
    if (!pochePossible()) return dire('Ce navigateur ne sait pas garder l’écran allumé. Ouvrez la page dans Chrome, ou dans Safari sur iPhone.');
    if (!partage()) reglerPartage(true); else if (veille == null) ecouter();
    try { await entrerPoche(() => veille == null ? 'GPS refusé : autorisez la position dans le navigateur' : !position ? 'Recherche de votre position…' : !position.dedans ? 'Hors du domaine : position non envoyée' : !enLigne ? 'Pas de réseau, envoi en attente' : `Position envoyée il y a ${Math.max(0, Math.round((Date.now() - envoi) / 1000))} s`, () => { if (vue === 'amis' && !choix) garder(); }); }
    catch { dire('L’écran ne peut pas rester allumé. Désactivez l’économie d’énergie, puis réessayez.'); }
  },
  partager() { reglerPartage(!partage()); garder(); }, async quitter() { await quitterGroupe(); afficher(); dire('Vous avez quitté le groupe'); },
  ami(b) { const a = amis.get(b.dataset.id); centrer = false; boutonPosition(); aller('carte'); carte.map.easeTo({ center: a.pos, zoom: Math.max(15, carte.map.getZoom()) }); },
  retrouver(b) { plan.mode = 'aller'; plan.vers = 'ami:' + b.dataset.id; if (position?.dedans) plan.de = 'moi'; aller('parcours'); calculer(); },
  poser() { poserToit = true; aller('carte'); dire('Touchez la carte à l’endroit de votre hébergement.'); },
};
function garder() { const y = contenu.scrollTop, x = [...contenu.querySelectorAll('.defile')].map(d => d.scrollLeft); afficher(); contenu.scrollTop = y; contenu.querySelectorAll('.defile').forEach((d, i) => { d.scrollLeft = x[i] ?? 0; }); }
contenu.onclick = e => { const b = e.target.closest('[data-f]'); if (b) actions[b.dataset.f]?.(b); };
contenu.addEventListener('focusin', e => {
  if (e.target.id === 'recherche' && vue === 'filtre') { cran('haut'); setTimeout(() => { const b = contenu.querySelector('.barre-liste'); if (b) contenu.scrollTop += b.getBoundingClientRect().top - contenu.getBoundingClientRect().top; }, 360); }
  if (e.target.id === 'lien-groupe') e.target.select(); });
contenu.oninput = e => {
  if (e.target.id === 'longueur') {
    const c = e.target; filtre.longueur = +c.value; c.style.setProperty('--p', c.value / c.max * 100 + '%');
    $('valeur-longueur').textContent = texteLongueur(filtre.longueur); c.setAttribute('aria-valuetext', texteLongueur(filtre.longueur)); filtrer(false);
  }
  if (e.target.id === 'recherche') { if (filtre.genre === 'pistes') { filtre.texte = e.target.value; filtrer(false); } else { filtre.texteRemontees = e.target.value; $('liste').innerHTML = lignesListe(); compter(); } } };
contenu.onchange = async e => { const { id, value } = e.target;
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
