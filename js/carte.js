// Carte MapLibre : style, couches et repères. Tout vient de fichiers locaux.
import { Map as Carte, Marker, AttributionControl, setWorkerUrl } from '../vendor/maplibre-gl.mjs';
import { emprise } from './geo.js';

setWorkerUrl(new URL('../vendor/maplibre-gl-worker.mjs', import.meta.url).href);

export const TEINTES = { verte: '#0b8f55', bleue: '#1667cf', rouge: '#d3263a', noire: '#16191f' };
const COULEUR = ['match', ['get', 'couleur'], ...Object.entries(TEINTES).flat(), '#56708b'];
const GRAS = ['Signal-Bold'], NORMAL = ['Texte-Semibold'];
const large = (a, b, c) => ['interpolate', ['exponential', 1.5], ['zoom'], 12, a, 15, b, 17, c];
const collection = features => ({ type: 'FeatureCollection', features });
const trait = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: coordinates.map(p => p.slice(0, 2)) } });
const VIDE = collection([]);

export class CarteStation {
  constructor(station, fond) {
    this.station = station; this.relief = false;
    this.bornes = emprise([...station.pistes, ...station.remontees].map(p => p.trace));
    const [o, s, e, n] = station.emprise, src = () => ({ type: 'raster-dem', tiles: ['relief://{z}/{x}/{y}'], tileSize: 256, minzoom: 9, maxzoom: 14, encoding: 'mapbox' });
    this.map = new Carte({
      container: 'carte', ...(innerWidth >= 860 ? { bounds: this.bornes, fitBoundsOptions: { padding: { top: 60, bottom: 60, left: 140, right: 100 } } }
        : { center: [(this.bornes[0][0] + this.bornes[1][0]) / 2, (this.bornes[0][1] + this.bornes[1][1]) / 2], zoom: 12.75 }),
      maxBounds: [[o - 0.03, s - 0.025], [e + 0.03, n + 0.025]], minZoom: 10.5, maxZoom: 18, maxPitch: 75, attributionControl: false, clickTolerance: 6,
      style: {
        version: 8,
        sources: { fond: { type: 'geojson', data: fond }, hors: { type: 'geojson', data: this.hors() }, ombre: src(), terrain: src(), pistes: { type: 'geojson', data: VIDE }, remontees: { type: 'geojson', data: VIDE }, points: { type: 'geojson', data: this.points() }, choix: { type: 'geojson', data: VIDE }, parcours: { type: 'geojson', data: VIDE } },
        sky: { 'sky-color': '#5f9bd6', 'horizon-color': '#dbe8f4', 'fog-color': '#e6eef6', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75 },
        layers: this.couches(),
      },
    });
    this.map.addControl(new AttributionControl({ compact: true, customAttribution: '© contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · relief et bâtiments IGN' }), 'bottom-left');
    this.map.touchZoomRotate.enable();
    this.pret = new Promise(r => this.map.once('load', r)).then(() => this.fleches());
  }

  couches() {
    const F = k => ['==', ['get', 'k'], k], ouverte = ['!=', ['get', 'etat'], 'ferme'], fermee = ['==', ['get', 'etat'], 'ferme'], rond = { 'line-cap': 'round', 'line-join': 'round' };
    return [
      { id: 'sol', type: 'background', paint: { 'background-color': '#eef3f8' } },
      { id: 'ombre', type: 'hillshade', source: 'ombre', paint: { 'hillshade-exaggeration': 0.42, 'hillshade-shadow-color': '#5d7fa6', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#8fabc8', 'hillshade-illumination-direction': 315 } },
      { id: 'foret', type: 'fill', source: 'fond', filter: F('foret'), paint: { 'fill-color': '#6f9486', 'fill-opacity': 0.3 } },
      { id: 'courbes', type: 'line', source: 'fond', filter: F('courbe'), minzoom: 12.5, paint: { 'line-color': '#6d8cab', 'line-opacity': ['case', ['==', ['get', 'm'], 1], 0.5, 0.22], 'line-width': ['case', ['==', ['get', 'm'], 1], 1.1, 0.7] } },
      { id: 'eau', type: 'fill', source: 'fond', filter: F('eau'), paint: { 'fill-color': '#9cc3e0' } },
      { id: 'ruisseau', type: 'line', source: 'fond', filter: F('ruisseau'), minzoom: 13.5, paint: { 'line-color': '#9cc3e0', 'line-width': 1 } },
      { id: 'route', type: 'line', source: 'fond', filter: F('route'), layout: rond, paint: { 'line-color': '#8d97a3', 'line-opacity': ['case', ['==', ['get', 'm'], 1], 0.8, 0.4], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 16, ['case', ['==', ['get', 'm'], 1], 5, 2]] } },
      { id: 'bati', type: 'fill-extrusion', source: 'fond', filter: F('bati'), minzoom: 13, paint: { 'fill-extrusion-color': '#c4b6a6', 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': 0.9 } },
      { id: 'hors', type: 'fill', source: 'hors', paint: { 'fill-color': '#dfe8f1', 'fill-antialias': false } },
      { id: 'choix', type: 'line', source: 'choix', layout: rond, paint: { 'line-color': '#ff5c14', 'line-width': large(9, 17, 40), 'line-opacity': 0.95 } },
      { id: 'pistes-bord', type: 'line', source: 'pistes', filter: ouverte, layout: rond, paint: { 'line-color': '#ffffff', 'line-width': large(4, 9.5, 27) } },
      { id: 'pistes-fermees', type: 'line', source: 'pistes', filter: fermee, layout: { 'line-join': 'round' }, paint: { 'line-color': COULEUR, 'line-opacity': 0.42, 'line-width': large(1.4, 3, 7), 'line-dasharray': [2, 1.6] } },
      { id: 'pistes', type: 'line', source: 'pistes', filter: ouverte, layout: rond, paint: { 'line-color': COULEUR, 'line-width': large(2.4, 6, 20) } },
      { id: 'sens', type: 'symbol', source: 'pistes', filter: ouverte, minzoom: 13.7, layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'icon-image': 'fleche', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13.7, 0.2, 17, 0.42], 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map' } },
      { id: 'remontees', type: 'line', source: 'remontees', paint: { 'line-color': '#12304f', 'line-width': large(1.3, 2.4, 4), 'line-opacity': ['case', fermee, 0.3, 1] } },
      { id: 'pylones', type: 'circle', source: 'remontees', minzoom: 12.5, paint: { 'circle-color': '#ffffff', 'circle-stroke-color': '#12304f', 'circle-radius': large(1.6, 3.2, 6), 'circle-stroke-width': 1.5, 'circle-opacity': ['case', fermee, 0.4, 1], 'circle-stroke-opacity': ['case', fermee, 0.4, 1] } },
      { id: 'parcours-bord', type: 'line', source: 'parcours', layout: rond, paint: { 'line-color': '#12304f', 'line-width': large(7, 12, 26) } },
      { id: 'parcours', type: 'line', source: 'parcours', layout: rond, paint: { 'line-color': ['case', ['get', 'faite'], '#ffc4a8', '#ff5c14'], 'line-width': large(4.5, 8, 20) } },
      { id: 'parcours-sens', type: 'symbol', source: 'parcours', layout: { 'symbol-placement': 'line', 'symbol-spacing': 60, 'icon-image': 'fleche', 'icon-size': 0.34, 'icon-allow-overlap': true } },
      { id: 'noms-sommets', type: 'symbol', source: 'points', filter: ['==', ['get', 'k'], 'sommet'], minzoom: 12.6, layout: { 'text-field': ['concat', ['get', 'nom'], '\n', ['get', 'alt'], ' m'], 'text-font': NORMAL, 'text-size': 12, 'text-max-width': 9, 'symbol-sort-key': 3 }, paint: { 'text-color': '#3f5a76', 'text-halo-color': '#f4f8fb', 'text-halo-width': 1.6 } },
      { id: 'noms-remontees', type: 'symbol', source: 'remontees', minzoom: 13, layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'nom'], 'text-font': NORMAL, 'text-size': 13, 'text-offset': [0, -0.9] }, paint: { 'text-color': '#12304f', 'text-halo-color': '#ffffff', 'text-halo-width': 2, 'text-opacity': ['case', fermee, 0.55, 1] } },
      { id: 'noms-pistes', type: 'symbol', source: 'pistes', minzoom: 12.4, filter: ['!', ['has', 'variante']], layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'nom'], 'text-font': GRAS, 'text-size': ['interpolate', ['linear'], ['zoom'], 12.4, 14, 16, 22], 'text-offset': [0, -1], 'text-max-angle': 50 }, paint: { 'text-color': COULEUR, 'text-halo-color': '#ffffff', 'text-halo-width': 2.4, 'text-opacity': ['case', fermee, 0.6, 1] } },
      { id: 'parkings', type: 'symbol', source: 'points', filter: ['==', ['get', 'k'], 'parking'], minzoom: 13, layout: { 'icon-image': 'parking', 'icon-size': 0.5, 'text-field': ['get', 'nom'], 'text-font': NORMAL, 'text-size': 12, 'text-offset': [0, 1.4], 'text-optional': true }, paint: { 'text-color': '#12304f', 'text-halo-color': '#ffffff', 'text-halo-width': 2 } },
    ];
  }

  /** Cache les alentours, là où l'on n'a pas de relief. */
  hors() {
    const [o, s, e, n] = this.station.emprise, m = 0.0007;
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[o - 1, s - 1], [e + 1, s - 1], [e + 1, n + 1], [o - 1, n + 1], [o - 1, s - 1]], [[o + m, s + m], [o + m, n - m], [e - m, n - m], [e - m, s + m], [o + m, s + m]]] } };
  }

  points() {
    const p = (pos, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: pos } });
    return collection([...this.station.sommets.map(s => p(s.pos, { k: 'sommet', nom: s.nom, alt: s.alt })), ...this.station.parkings.map(s => p(s.pos, { k: 'parking', nom: s.nom }))]);
  }

  fleches() {
    const image = (dessin) => { const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d'); dessin(x); return x.getImageData(0, 0, 48, 48); };
    this.map.addImage('fleche', image(x => { x.lineWidth = 9; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(16, 10); x.lineTo(32, 24); x.lineTo(16, 38); x.stroke(); }), { sdf: false });
    this.map.addImage('parking', image(x => { x.fillStyle = '#12304f'; x.beginPath(); x.roundRect(2, 2, 44, 44, 10); x.fill(); x.fillStyle = '#fff'; x.font = '800 34px "Sofia Sans"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('P', 24, 26); }));
  }

  /** (Re)dessine pistes et remontées selon le bulletin. */
  dessiner(etatDe, garder = () => true) {
    const f = this.station.pistes.filter(garder).flatMap(p => { const q = { id: p.id, nom: p.nom, couleur: p.couleur, etat: etatDe(p.id) }; return [trait(p.trace, q), ...p.variantes.map(v => trait(v, { ...q, variante: true }))]; });
    f.push(...this.station.liaisons.map(l => trait(l.trace, { nom: '', couleur: l.couleur, etat: 'ouvert', variante: true })));
    this.map.getSource('pistes').setData(collection(f));
    this.map.getSource('remontees').setData(collection(this.station.remontees.map(r => trait(r.trace, { id: r.id, nom: r.nom, etat: etatDe(r.id) }))));
  }
  choisir(objet) { this.map.getSource('choix').setData(objet ? collection([objet.trace, ...objet.variantes ?? []].map(t => trait(t, {}))) : VIDE); }
  montrerParcours(etapes, active = 0) { this.map.getSource('parcours').setData(etapes ? collection(etapes.map((e, i) => trait(e.trace, { faite: i < active }))) : VIDE); }

  marges(bas = 0) {
    return innerWidth >= 860 ? { top: 40, bottom: 40, right: 90, left: document.body.classList.contains('volet') ? 520 : 120 } : { top: 100, right: 74, left: 24, bottom: bas + 90 };
  }
  cadrer(traces, bas) { this.map.fitBounds(traces ? emprise(traces) : this.bornes, { padding: this.marges(bas), maxZoom: 15.5, pitch: this.relief ? 55 : 0, bearing: this.map.getBearing(), duration: 700 }); }

  basculerRelief(oui) {
    this.relief = oui;
    this.map.setTerrain(oui ? { source: 'terrain', exaggeration: 1.25 } : null);
    this.map.easeTo({ pitch: oui ? 62 : 0, bearing: oui ? 160 : 0, zoom: this.map.getZoom() + (oui ? 0.35 : -0.35), duration: 900 });
  }

  toucher(fn) {
    this.map.on('click', e => {
      const { x, y } = e.point, r = 16, trouves = this.map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers: ['noms-pistes', 'noms-remontees', 'pistes', 'pistes-fermees', 'remontees'] });
      fn(trouves.find(f => f.properties.id)?.properties.id ?? null, [e.lngLat.lng, e.lngLat.lat]);
    });
  }
  repereAmi(nom, teinte, auClic) {
    const el = document.createElement('div'); el.className = 'ami'; el.style.setProperty('--a', teinte);
    const t = document.createElement('span'); t.textContent = nom; el.append(t, document.createElement('i'));      // textContent : le nom vient d'un autre téléphone
    el.addEventListener('click', e => { e.stopPropagation(); auClic(); });
    return new Marker({ element: el, anchor: 'bottom', offset: [0, 7] });
  }
  repere(classe, contenu = '') { const el = document.createElement('div'); el.className = classe; el.innerHTML = contenu; return new Marker({ element: el, rotationAlignment: 'map' }); }
}
