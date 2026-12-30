// Mémoire du téléphone (favoris, pistes faites, dernier bulletin). Ne bloque jamais l'appli si elle est refusée.
const P = 'skistations.';
export const lire = (k, defaut) => { try { return JSON.parse(localStorage.getItem(P + k)) ?? defaut; } catch { return defaut; } };
export const ecrire = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch { /* mémoire pleine ou refusée */ } };
