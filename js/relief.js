// Fabrique les tuiles d'altitude à partir d'une seule grille, pour que le relief marche sans réseau.
import { addProtocol } from '../vendor/maplibre-gl.mjs';

export async function preparerRelief(station) {
  const { fichier, nx, ny } = station.relief, [o, s, e, n] = station.emprise;
  const Z = new Int16Array(await (await fetch('data/' + fichier)).arrayBuffer());
  let somme = 0; for (const z of Z) somme += z;
  const moyenne = somme / Z.length / 10;
  const alt = (lon, lat) => {
    const u = (lon - o) / (e - o) * nx - 0.5, v = (n - lat) / (n - s) * ny - 0.5;
    const cu = Math.min(nx - 1.001, Math.max(0, u)), cv = Math.min(ny - 1.001, Math.max(0, v));
    const i = cu | 0, j = cv | 0, a = cu - i, b = cv - j, k = j * nx + i;
    const h = ((Z[k] * (1 - a) + Z[k + 1] * a) * (1 - b) + (Z[k + nx] * (1 - a) + Z[k + nx + 1] * a) * b) / 10;
    const hors = Math.min(1, Math.hypot(u - cu, v - cv) / 130);                  // hors de la grille : le relief s'efface en douceur
    return h + (moyenne - h) * hors * hors * (3 - 2 * hors);
  };
  addProtocol('relief', async ({ url }) => {
    const [z, x, y] = url.slice(9).split('/').map(Number), T = 256, m = 2 ** z, d = new Uint8ClampedArray(T * T * 4);
    for (let j = 0, p = 0; j < T; j++) {
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / T) / m))) * 180 / Math.PI;
      for (let i = 0; i < T; i++) {
        const v = Math.round((alt((x + (i + 0.5) / T) / m * 360 - 180, lat) + 10000) * 10);
        d[p++] = v >> 16; d[p++] = v >> 8 & 255; d[p++] = v & 255; d[p++] = 255;
      }
    }
    return { data: await createImageBitmap(new ImageData(d, T, T), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) };
  });
  return alt;
}
