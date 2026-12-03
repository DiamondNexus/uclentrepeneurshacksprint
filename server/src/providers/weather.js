import { config } from '../config.js';
import { fetchJson } from '../lib/http.js';

// WMO weather interpretation codes → short descriptions.
const WMO = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'rain showers', 81: 'heavy showers', 82: 'violent showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with heavy hail',
};

/** Current conditions + whether it's dark, from Open-Meteo (no key required). */
export async function getWeather({ lat, lng }) {
  if (config.demo) {
    const hour = new Date().getHours();
    return { temperature: 9, precipitation: 0.2, windSpeed: 18, description: 'light drizzle', isDay: hour >= 7 && hour < 17, sunset: '16:00', source: 'demo' };
  }
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,precipitation,weather_code,wind_speed_10m,is_day&daily=sunrise,sunset&timezone=Europe%2FLondon&forecast_days=1`;
  const d = await fetchJson(url, { ttlMs: 10 * 60e3, timeoutMs: 8000 });
  return {
    temperature: d.current.temperature_2m,
    precipitation: d.current.precipitation,
    windSpeed: d.current.wind_speed_10m,
    description: WMO[d.current.weather_code] ?? 'unknown',
    isDay: d.current.is_day === 1,
    sunrise: d.daily?.sunrise?.[0]?.slice(11),
    sunset: d.daily?.sunset?.[0]?.slice(11),
    source: 'open-meteo',
  };
}
