// Icônes des remontées mécaniques, dessinées sur une grille de 24. Les mêmes tracés servent aux listes et à la carte.
const TRACES = {
  Télésiège: 'M3 5l18-2.500M12 3.800v2.700a2.500 2.500 0 01-2.500 2.500H7.500v8h9M7.500 13H14M15.500 17v4H19',
  Télécabine: 'M3 5l18-2.500M12 3.800V9M8 9h8a3 3 0 013 3v5a3 3 0 01-3 3H8a3 3 0 01-3-3v-5a3 3 0 013-3zM5 14.500h14M12 9v5.500',
  Téléphérique: 'M3 5l18-2.500M12 3.800V9M5 9h14a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2v-7a2 2 0 012-2zM3 14.500h18M9 9v5.500M15 9v5.500',
  Téléski: 'M3 5l18-2.500M10 4l4.500 9.500M10.800 15.200l7.400-3.400M3 21.500l18-5',
  Tapis: 'M4.700 15.200l12.500-7a2.700 2.700 0 012.600 4.700l-12.500 7a2.700 2.700 0 01-2.600-4.700zM9.200 12.700l2.600 4.700M13 10.600l2.600 4.700',
  Funiculaire: 'M3 21.500l18-7.200M5.500 17.500v-9L18.500 3.300v9M5.500 13l13-5.200M12 5.900v9',
};
export const TYPES = Object.keys(TRACES);
export const traceRemontee = type => TRACES[type] ?? TRACES.Télésiège;
export const iconeRemontee = type => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${traceRemontee(type)}"/></svg>`;
