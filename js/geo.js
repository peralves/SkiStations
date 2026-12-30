// Petites fonctions de géométrie. Positions : [longitude, latitude, altitude?].
const R = 6371008.8, rad = Math.PI / 180;

export function distance(a, b) {
  const x = (b[0] - a[0]) * rad * Math.cos((a[1] + b[1]) / 2 * rad), y = (b[1] - a[1]) * rad;
  return Math.hypot(x, y) * R;
}

export function longueur(trace) {
  let s = 0;
  for (let i = 1; i < trace.length; i++) s += distance(trace[i - 1], trace[i]);
  return s;
}

/** Point de la trace le plus proche de `pos` : { d (m), i (indice du segment), le (m parcourus) }. */
export function plusProche(pos, trace) {
  const kx = R * rad * Math.cos(pos[1] * rad), ky = R * rad;
  let best = { d: Infinity, i: 0, le: 0 }, cumul = 0;
  for (let i = 1; i < trace.length; i++) {
    const ax = (trace[i - 1][0] - pos[0]) * kx, ay = (trace[i - 1][1] - pos[1]) * ky;
    const dx = (trace[i][0] - pos[0]) * kx - ax, dy = (trace[i][1] - pos[1]) * ky - ay;
    const l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, l = Math.sqrt(l2);
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.d) best = { d, i: i - 1, le: cumul + t * l };
    cumul += l;
  }
  return best;
}

export function emprise(traces) {
  let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const t of traces) for (const [x, y] of t) { o = Math.min(o, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [[o, s], [e, n]];
}
