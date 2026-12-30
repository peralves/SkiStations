// Export GPX (Samsung Health, OsmAnd, Garmin…).
const x = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function gpx(nom, trace) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SkiStations" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${x(nom)}</name><copyright author="OpenStreetMap contributors"><license>https://opendatacommons.org/licenses/odbl/</license></copyright></metadata><trk><name>${x(nom)}</name><trkseg>${trace.map(p => `<trkpt lat="${p[1]}" lon="${p[0]}"><ele>${p[2]}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;
}
export function telecharger(nom, trace) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([gpx(nom, trace)], { type: 'application/gpx+xml' }));
  a.download = nom.replace(/[\\/:*?"<>|]/g, ' ') + '.gpx'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
