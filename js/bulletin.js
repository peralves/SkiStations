// Lecture du bulletin d'ouverture de la station (pages Lumiplan).
// La page n'autorise pas la lecture directe par un autre site : elle passe par le lecteur public r.jina.ai.
const LECTEUR = 'https://r.jina.ai/';
const ETATS = { opened: 'ouvert', scheduled: 'prevu', closed: 'ferme', delayed: 'retard' };

export const cle = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const sansPrefixe = s => s.replace(/^(TSD|TSF|TS|TK|TC|TELECORDE|TAPIS) /, '');

/** Transforme le HTML du bulletin en { maj, etats, neige, avalanche, compte }. Lève une erreur si la page n'est pas reconnue. */
export function lireBulletin(html, station) {
  const blocs = html.split(/class="POI_info"/).slice(1), lus = { p: new Map(), r: new Map() };
  for (const b of blocs) {
    const nom = b.match(/class="nom">([^<]+)</)?.[1], etat = b.match(/lp_runway_trail_(\w+)\.svg/)?.[1], type = b.match(/image\/type\/(\w+)\.svg/)?.[1] ?? '';
    if (!nom || !etat) continue;
    const h = b.match(/class="heure">\s*<span>\s*(\d\d:\d\d)[\s\S]*?(\d\d:\d\d)/);
    const damage = b.match(/image\/damage\/(\w+)\.svg/)?.[1];
    const v = { etat: ETATS[etat] ?? 'inconnu', de: h?.[1] ?? null, a: h?.[2] ?? null, damee: damage ? damage === 'groomed' : null };
    const n = cle(nom.replace(/&#0?39;/g, "'").replace(/&amp;/g, '&'));
    if (type.startsWith('DOWNHILL')) lus.p.set(n, v);
    else { lus.r.set(n, v); if (!lus.r.has(sansPrefixe(n))) lus.r.set(sansPrefixe(n), v); }
  }
  if (lus.p.size < 5) throw new Error('Bulletin illisible');
  const etats = {};
  for (const p of station.pistes) etats[p.id] = lus.p.get(cle(p.bulletin)) ?? { etat: 'inconnu' };
  for (const r of station.remontees) etats[r.id] = lus.r.get(cle(r.bulletin)) ?? { etat: 'inconnu' };
  const maj = html.match(/Mis à jour le (\d\d)\/(\d\d)\/(\d{4}) à (\d\d:\d\d)/);
  const neige = [...html.matchAll(/bloc_title_text">\s*(STATION|ALTITUDE)\s*<\/h2>\s*<h2>\s*-\s*(\d+) m[\s\S]*?class="text">\s*(\d+) cm[\s\S]*?class="text">\s*(\d+) cm[\s\S]*?text_italic">\s*([\d/]+)/g)]
    .map(m => ({ lieu: m[1] === 'STATION' ? 'Station' : 'Sommet', alt: +m[2], cm: +m[3], derniere: +m[4], le: m[5] }));
  const av = html.match(/avalanche_risk\/R(\d)/);
  return { maj: maj ? `${maj[3]}-${maj[2]}-${maj[1]}T${maj[4]}` : null, etats, neige, avalanche: av ? +av[1] : null };
}

export async function chargerBulletin(station) {
  const r = await fetch(LECTEUR + station.bulletin, { headers: { 'x-respond-with': 'html', 'x-no-cache': 'true' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('Bulletin indisponible (' + r.status + ')');
  return { ...lireBulletin(await r.text(), station), lu: Date.now() };
}
