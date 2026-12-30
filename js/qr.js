// QR code : affichage et lecture par l'appareil photo.
import qrcode from '../vendor/qrcode.mjs';

export function dessinerQr(texte) {
  const q = qrcode(0, 'M'); q.addData(texte); q.make();
  const n = q.getModuleCount(), m = 4; let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" role="img" aria-label="QR code d’invitation" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 2 * m}v${n + 2 * m}H0z"/><path fill="#000" d="${d}"/></svg>`;
}

/** Fonction qui lit un QR code dans une vidéo : lecteur du téléphone s'il existe et répond, sinon jsQR. */
async function lecteur() {
  try {
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      const b = new BarcodeDetector({ formats: ['qr_code'] }); let secours = null;
      return async v => { if (secours) return secours(v); try { return (await b.detect(v))[0]?.rawValue ?? null; } catch { secours = await lecteurJs(); return null; } };
    }
  } catch { /* on passe à jsQR */ }
  return lecteurJs();
}
async function lecteurJs() {
  if (!window.jsQR) await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'vendor/jsqr.js'; s.onload = ok; s.onerror = () => ko(new Error('Lecteur de QR code non chargé')); document.head.append(s); });
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  return async v => { const k = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * k; c.height = v.videoHeight * k; x.drawImage(v, 0, 0, c.width, c.height); const i = x.getImageData(0, 0, c.width, c.height); return window.jsQR(i.data, c.width, c.height)?.data ?? null; };
}

/** Lit un QR code dans une photo (secours quand la caméra en direct est refusée). Renvoie son texte, ou null. */
export async function lirePhoto(fichier) {
  await lecteurJs();
  const i = await createImageBitmap(fichier), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  for (const cote of [900, 1500, 500]) {
    const k = Math.min(1, cote / Math.max(i.width, i.height)); c.width = i.width * k; c.height = i.height * k; x.drawImage(i, 0, 0, c.width, c.height);
    const t = window.jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data; if (t) return t;
  }
  return null;
}

/** Ouvre l'appareil photo. `accepter(texte)` renvoie une valeur si le code convient. Renvoie cette valeur, ou null si l'on ferme. */
export async function scanner(accepter) {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('Caméra absente', 'NotFoundError');
  let flux;
  try { flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
  catch (e) {                                                                     // certains téléphones refusent la caméra arrière demandée ainsi : on prend celle qu'ils donnent
    if (e.name === 'NotAllowedError') throw e;
    await new Promise(r => setTimeout(r, 400));
    flux = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
  const d = document.createElement('dialog'); d.id = 'scanner'; d.setAttribute('aria-label', 'Scanner un QR code');
  d.innerHTML = '<video playsinline muted></video><div class="viseur"></div><p role="status">Placez le QR code dans le cadre</p><button class="action" type="button">Annuler</button>';
  document.body.append(d); d.showModal();
  const v = d.querySelector('video'); let fini = false, resultat = null;
  const ferme = new Promise(r => { d.onclose = r; }); d.querySelector('button').onclick = () => d.close();
  try {
    v.srcObject = flux; v.play().catch(() => { });
    ferme.then(() => { fini = true; });
    const lire = await lecteur();
    while (!fini) {
      if (v.videoWidth) { const t = await lire(v).catch(() => null); if (t && !fini) { resultat = accepter(t); if (resultat) break; d.querySelector('p').textContent = 'Ce QR code n’est pas une invitation SkiStations'; } }
      await new Promise(r => setTimeout(r, 200));
    }
  } finally { flux.getTracks().forEach(t => t.stop()); if (d.open) d.close(); d.remove(); }
  return resultat;
}
