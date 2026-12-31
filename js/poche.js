// Mode poche : une page ne reçoit plus le GPS écran éteint. On garde donc l'écran allumé, mais noir et insensible au toucher.
let verrou = null, ecran = null, minuteur = 0;
export const pocheActive = () => !!ecran;
/** Réveille l'écran noir quelques secondes, par exemple à l'arrivée d'un message. */
export const reveillerPoche = () => reveil?.();
let reveil = null;
export const pochePossible = () => 'wakeLock' in navigator;

async function garderAllume() {
  if (!ecran || document.hidden || (verrou && !verrou.released)) return;
  verrou = await navigator.wakeLock.request('screen');
}

/**
 * Ne se déclenche que par un vrai geste : écran déjà réveillé, doigt posé sur la pastille, puis glissé sans saut jusqu'au bout.
 * Un toucher ailleurs sur la glissière, même tout à droite, ne fait rien.
 */
function glissiere(piste, pastille, reveille, montrer, fini) {
  let g = null;
  const placer = x => { pastille.style.transform = `translateX(${x}px)`; }, lacher = () => { g = null; pastille.classList.remove('tenue'); placer(0); };
  pastille.addEventListener('pointerdown', e => {
    if (g) return lacher();                                                                                // deuxième doigt : on annule
    if (!reveille() || !e.isPrimary) return;
    g = { id: e.pointerId, x0: e.clientX, x: 0, t: e.timeStamp, course: piste.clientWidth - pastille.offsetWidth - 12 };
    pastille.setPointerCapture(e.pointerId); pastille.classList.add('tenue');
  });
  pastille.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const x = Math.max(0, Math.min(g.course, e.clientX - g.x0));
    if (Math.abs(x - g.x) > g.course * 0.4) return lacher();                                               // saut brusque : ce n'est pas un doigt qui glisse
    g.x = x; placer(x); montrer();
  });
  pastille.addEventListener('pointerup', e => { if (!g || e.pointerId !== g.id) return; const ok = g.x >= g.course * 0.95 && e.timeStamp - g.t > 200; lacher(); if (ok) fini(); });
  pastille.addEventListener('pointercancel', lacher); pastille.addEventListener('lostpointercapture', () => g && lacher());
}

/** Lance le mode poche. `etat()` donne la ligne d'information. Lève une erreur si l'écran ne peut pas rester allumé. */
export async function entrerPoche(etat, sortie) {
  if (ecran) return;
  const d = ecran = document.createElement('dialog'); d.id = 'poche'; d.setAttribute('aria-label', 'Mode poche');
  d.innerHTML = '<div class="infos"><strong></strong><p role="status"></p></div><div class="glisser"><span>Glissez pour sortir</span><button type="button" aria-label="Sortir du mode poche"></button></div>';
  const info = d.querySelector('p'), heure = d.querySelector('strong'), piste = d.querySelector('.glisser'), pastille = piste.querySelector('button');
  const maj = () => { heure.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); info.textContent = (verrou && !verrou.released ? '' : 'L’écran risque de s’éteindre. ') + etat(); };
  let veille; const montrer = () => { d.classList.add('visible'); maj(); clearTimeout(veille); veille = setTimeout(() => d.classList.remove('visible'), 6000); };
  const visible = () => { if (!document.hidden) garderAllume().catch(() => { }).finally(maj); };
  const sortir = () => {
    if (!ecran) return; ecran = reveil = null; clearInterval(minuteur); clearTimeout(veille); document.removeEventListener('visibilitychange', visible);
    verrou?.release().catch(() => { }); verrou = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    d.close(); d.remove(); sortie();
  };
  try { await garderAllume(); } catch (e) { ecran = null; throw e; }
  document.body.append(d); d.showModal();
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => { });                 // cache aussi les barres du téléphone
  d.addEventListener('cancel', e => { e.preventDefault(); montrer(); });                                   // le geste « retour » ne fait pas sortir
  glissiere(piste, pastille, () => d.classList.contains('visible'), montrer, sortir);
  pastille.onclick = e => { if (e.detail === 0) sortir(); };                                               // clavier ou lecteur d'écran, jamais un toucher
  document.addEventListener('visibilitychange', visible);
  minuteur = setInterval(() => { if (d.classList.contains('visible')) maj(); garderAllume().catch(() => { }); }, 5000);
  d.addEventListener('pointerdown', montrer);
  reveil = montrer; montrer();
}
