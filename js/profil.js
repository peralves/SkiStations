// Profil d'altitude d'une piste : silhouette de la pente, soulignée d'un trait dont la couleur dit la raideur.
import { distance } from './geo.js';
export const PENTES = [[15, '#9fb3d9', '&lt; 15 %'], [30, '#3f62ad', '15–30 %'], [45, '#e08a3c', '30–45 %'], [Infinity, '#bd2a3f', '&gt; 45 %']];

export function profil(trace, le = null) {
  const L = 350, H = 128, bas = 22, haut = 12, m = 4;
  const d = [0]; for (let i = 1; i < trace.length; i++) d.push(d[i - 1] + distance(trace[i - 1], trace[i]));
  const tot = d.at(-1), zs = trace.map(p => p[2]), z0 = Math.min(...zs), z1 = Math.max(...zs), ecart = Math.max(z1 - z0, 60);
  const X = v => m + v / tot * (L - 2 * m), Y = z => H - bas - 6 - (z - z0) / ecart * (H - bas - haut - 6);
  const altA = v => { let i = 1; while (i < d.length - 1 && d[i] < v) i++; const t = (v - d[i - 1]) / (d[i] - d[i - 1] || 1); return zs[i - 1] + (zs[i] - zs[i - 1]) * t; };
  const n = Math.max(6, Math.min(60, Math.round(tot / 35))), P = Array.from({ length: n + 1 }, (_, k) => { const v = tot * k / n; return [X(v), Y(altA(v)), altA(v)]; }), f = v => v.toFixed(1);
  const troncons = [];
  for (let k = 0; k < n; k++) {
    const c = PENTES.find(p => (P[k][2] - P[k + 1][2]) / (tot / n) * 100 < p[0])[1], der = troncons.at(-1);
    if (der?.c === c) der.d += `L${f(P[k + 1][0])} ${f(P[k + 1][1])}`; else troncons.push({ c, d: `M${f(P[k][0])} ${f(P[k][1])}L${f(P[k + 1][0])} ${f(P[k + 1][1])}` });
  }
  const ici = le == null ? '' : `<circle cx="${X(le)}" cy="${Y(altA(le))}" r="7" fill="#e2572b" stroke="#fff" stroke-width="3"/>`;
  return `<svg class="profil" viewBox="0 0 ${L} ${H}" role="img" aria-label="Profil : de ${Math.round(zs[0])} m à ${Math.round(zs.at(-1))} m"><defs><linearGradient id="versant" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#cdd5e8"/><stop offset="1" stop-color="#f3f5f9"/></linearGradient></defs><path fill="url(#versant)" d="M${P.map(p => f(p[0]) + ' ' + f(p[1])).join('L')}V${H - bas}H${m}Z"/>${troncons.map(t => `<path fill="none" stroke="${t.c}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" d="${t.d}"/>`).join('')}${ici}<text x="${m}" y="${H - 5}">${Math.round(zs[0])} m</text><text x="${L - m}" y="${H - 5}" text-anchor="end">${Math.round(zs.at(-1))} m</text></svg>`;
}
export const legende = '<div class="legende">' + PENTES.map(([, c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('') + '</div>';
