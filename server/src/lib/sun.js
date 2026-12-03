// Sunrise/sunset from the NOAA solar position equations: accurate to about a
// minute, needs no network, so "is it dark?" never depends on a weather API.
const rad = Math.PI / 180;

/** Sun elevation in degrees at `date` for (lat, lng). */
export function sunElevation(date, lat, lng) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lng) * rad;
  const ha = lst - ra;
  const el = Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha));
  return el / rad;
}

/** Dark = sun below civil twilight (-6°), when street lighting matters. */
export function isDarkAt(date, lat, lng) {
  return sunElevation(date, lat, lng) < -6;
}
