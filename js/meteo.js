// Prévisions Open-Meteo (données CC BY 4.0, usage non commercial).
const CIEL = [[0, 'Grand soleil'], [2, 'Éclaircies'], [3, 'Couvert'], [48, 'Brouillard'], [57, 'Bruine'], [67, 'Pluie'], [77, 'Neige'], [82, 'Averses'], [86, 'Averses de neige'], [99, 'Orage']];
export const ciel = code => CIEL.find(c => code <= c[0])?.[1] ?? '';
export async function chargerMeteo({ lat, lon, alt }) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&elevation=${alt}&timezone=Europe%2FParis&forecast_days=4&hourly=temperature_2m,weather_code,wind_gusts_10m,snowfall&daily=weather_code,temperature_2m_min,temperature_2m_max,snowfall_sum,wind_gusts_10m_max`;
  const r = await fetch(u, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('Météo indisponible');
  const d = await r.json();
  return {
    lu: Date.now(),
    heures: d.hourly.time.map((t, i) => ({ t, temp: Math.round(d.hourly.temperature_2m[i]), code: d.hourly.weather_code[i], rafales: Math.round(d.hourly.wind_gusts_10m[i]) })),
    jours: d.daily.time.map((t, i) => ({ t, min: Math.round(d.daily.temperature_2m_min[i]), max: Math.round(d.daily.temperature_2m_max[i]), code: d.daily.weather_code[i], neige: d.daily.snowfall_sum[i], rafales: Math.round(d.daily.wind_gusts_10m_max[i]) })),
  };
}
