// Profil d'altitude d'une piste, colorié selon la pente.
import { distance } from './geo.js';
export const PENTES = [[15, '#a9cdea', 'moins de 15 %'], [30, '#4f93d1', '15 à 30 %'], [45, '#e8963a', '30 à 45 %'], [Infinity, '#c5283a', 'plus de 45 %']];

export function profil(trace, le = null) {
  const L = 340, H = 118, bas = 18, haut = 16;
  const d = [0]; for (let i = 1; i < trace.length; i++) d.push(d[i - 1] + distance(trace[i - 1], trace[i]));
  const tot = d.at(-1), zs = trace.map(p => p[2]), z0 = Math.min(...zs), z1 = Math.max(...zs), ecart = Math.max(z1 - z0, 60);
  const X = m => m / tot * L, Y = z => H - bas - (z - z0) / ecart * (H - bas - haut);
  const altA = m => { let i = 1; while (i < d.length - 1 && d[i] < m) i++; const t = (m - d[i - 1]) / (d[i] - d[i - 1] || 1); return zs[i - 1] + (zs[i] - zs[i - 1]) * t; };
  const n = Math.max(6, Math.min(60, Math.round(tot / 35))); let s = '';
  for (let k = 0; k < n; k++) {
    const a = tot * k / n, b = tot * (k + 1) / n, za = altA(a), zb = altA(b), pente = (za - zb) / (b - a) * 100;
    s += `<path fill="${PENTES.find(p => pente < p[0])[1]}" d="M${X(a)} ${Y(za)}L${X(b) + 0.4} ${Y(zb)}V${H - bas}H${X(a)}Z"/>`;
  }
  const ici = le == null ? '' : `<circle cx="${X(le)}" cy="${Y(altA(le))}" r="6" fill="#ff5c14" stroke="#12304f" stroke-width="2.5"/>`;
  return `<svg class="profil" viewBox="0 0 ${L} ${H}" role="img" aria-label="Profil : de ${Math.round(zs[0])} m à ${Math.round(zs.at(-1))} m">${s}${ici}<text x="0" y="${H - 4}">${Math.round(zs[0])} m</text><text x="${L}" y="${H - 4}" text-anchor="end">${Math.round(zs.at(-1))} m</text></svg>`;
}
export const legende = '<div class="legende">' + PENTES.map(([, c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('') + '</div>';
