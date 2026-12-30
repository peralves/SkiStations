// Graphiques de l'onglet Stats. Renvoie du SVG, sans toucher à la page.
const hm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Altitude au fil de la journée ; les descentes prennent la couleur de la piste. */
export function courbeJour(toute, passages, altitude, couleurDe) {
  if (!passages.length) return '';
  const de = Math.min(...passages.map(p => p.debut)) - 5 * 60e3, a = Math.max(...passages.map(p => p.fin)) + 5 * 60e3, trace = toute.filter(p => p[0] >= de && p[0] <= a);   // cadré sur les heures de ski
  if (trace.length < 5) return '';
  const L = 350, H = 150, bas = 24, haut = 10, t0 = trace[0][0], t1 = Math.max(trace.at(-1)[0], t0 + 60e3), pas = Math.max(1, Math.ceil(trace.length / 700));
  const pts = trace.filter((_, i) => i % pas === 0).map(p => [p[0], altitude(p[1], p[2])]), zs = pts.map(p => p[1]), z0 = Math.floor(Math.min(...zs) / 50) * 50, z1 = Math.max(z0 + 150, Math.ceil(Math.max(...zs) / 50) * 50);
  const G = 44, X = t => G + (t - t0) / (t1 - t0) * (L - G - 4), Y = z => H - bas - (z - z0) / (z1 - z0) * (H - bas - haut), f = v => v.toFixed(1);
  const lignes = l => { let d = '', a = null; for (const p of l) { d += (!a || p[0] - a[0] > 150e3 ? 'M' : 'L') + f(X(p[0])) + ' ' + f(Y(p[1])); a = p; } return d; };
  const desc = passages.filter(p => p.genre === 'piste').map(p => `<path stroke="${couleurDe(p.id)}" stroke-width="2.6" d="${lignes(pts.filter(q => q[0] >= p.debut && q[0] <= p.fin))}"/>`).join('');
  return `<svg class="graphe" viewBox="0 0 ${L} ${H}" role="img" aria-label="Altitude au fil de la journée, de ${hm(t0)} à ${hm(t1)}"><g fill="none" stroke-linejoin="round" stroke-linecap="round"><path stroke="#e3e7ef" d="M${G} ${Y(z0)}H${L - 2}M${G} ${Y(z1)}H${L - 2}"/><path stroke="#a4abbb" stroke-width="1.5" d="${lignes(pts)}"/>${desc}</g><text x="0" y="${Y(z1) + 4}">${z1} m</text><text x="0" y="${Y(z0) + 4}">${z0} m</text><text x="${G}" y="${H - 5}">${hm(t0)}</text><text x="${L - 2}" y="${H - 5}" text-anchor="end">${hm(t1)}</text></svg>`;
}
/** Dénivelé descendu chaque jour d'une période. */
export function barresJours(liste) {
  const m = Math.max(1, ...liste.map(j => j.denivele));
  return `<ul class="barres">${liste.map(j => `<li><button type="button" data-f="statsjour" data-j="${j.jour}"><span>${new Date(j.jour + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}</span><i><u style="width:${Math.max(2, j.denivele / m * 100)}%"></u></i><b>${j.denivele.toLocaleString('fr-FR')} m</b></button></li>`).join('')}</ul>`;
}
