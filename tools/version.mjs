// Écrit dans sw.js la liste des fichiers à garder hors ligne et leur empreinte.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const racine = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dossiers = ['css', 'js', 'data', 'fonts', 'icons', 'vendor'];
export function attendu() {
  const f = ['index.html', 'manifest.webmanifest', ...dossiers.flatMap(d => fs.readdirSync(path.join(racine, d)).filter(n => !n.endsWith('.txt')).map(n => d + '/' + n))].sort();
  const h = crypto.createHash('sha256'); for (const n of f) h.update(n).update(fs.readFileSync(path.join(racine, n)));
  const sw = fs.readFileSync(path.join(racine, 'sw.js'), 'utf8');
  return sw.replace(/const VERSION = .*;/, `const VERSION = '${h.digest('hex').slice(0, 12)}';`).replace(/const FICHIERS = .*;/, `const FICHIERS = ${JSON.stringify(['./', ...f.filter(n => n !== 'index.html')])};`);
}
export const actuel = () => fs.readFileSync(path.join(racine, 'sw.js'), 'utf8');
if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(path.join(racine, 'sw.js'), attendu());
