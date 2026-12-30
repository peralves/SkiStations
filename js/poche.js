// Mode poche : une page ne reçoit plus le GPS écran éteint. On garde donc l'écran allumé, mais noir et insensible au toucher.
let verrou = null, ecran = null, minuteur = 0;
export const pocheActive = () => !!ecran;
export const pochePossible = () => 'wakeLock' in navigator;

async function garderAllume() {
  if (!ecran || document.hidden || (verrou && !verrou.released)) return;
  verrou = await navigator.wakeLock.request('screen');
}

/** Lance le mode poche. `etat()` donne la ligne d'information. Lève une erreur si l'écran ne peut pas rester allumé. */
export async function entrerPoche(etat, sortie) {
  if (ecran) return;
  const d = ecran = document.createElement('dialog'); d.id = 'poche'; d.setAttribute('aria-label', 'Mode poche');
  d.innerHTML = '<div class="infos"><strong></strong><p role="status"></p></div><label class="glisser"><span>Glissez pour sortir</span><input type="range" min="0" max="100" value="0" aria-label="Glissez jusqu’au bout pour sortir du mode poche"></label>';
  const info = d.querySelector('p'), heure = d.querySelector('strong'), curseur = d.querySelector('input');
  const maj = () => { heure.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); info.textContent = (verrou && !verrou.released ? '' : 'L’écran risque de s’éteindre. ') + etat(); };
  let veille; const montrer = () => { d.classList.add('visible'); maj(); clearTimeout(veille); veille = setTimeout(() => d.classList.remove('visible'), 6000); };
  const visible = () => { if (!document.hidden) garderAllume().catch(() => { }).finally(maj); };
  const sortir = () => {
    if (!ecran) return; ecran = null; clearInterval(minuteur); clearTimeout(veille); document.removeEventListener('visibilitychange', visible);
    verrou?.release().catch(() => { }); verrou = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    d.close(); d.remove(); sortie();
  };
  try { await garderAllume(); } catch (e) { ecran = null; throw e; }
  document.body.append(d); d.showModal();
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => { });                 // cache aussi les barres du téléphone
  d.addEventListener('cancel', e => { e.preventDefault(); montrer(); });                                   // le geste « retour » ne fait pas sortir
  d.addEventListener('pointerdown', montrer);
  curseur.oninput = () => { montrer(); if (+curseur.value >= 95) sortir(); };
  curseur.onchange = () => { curseur.value = 0; };
  document.addEventListener('visibilitychange', visible);
  minuteur = setInterval(() => { if (d.classList.contains('visible')) maj(); garderAllume().catch(() => { }); }, 5000);
  montrer();
}
