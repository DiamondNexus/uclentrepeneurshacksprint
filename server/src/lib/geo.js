// Lightweight geometry helpers. Coordinates are [lng, lat] (GeoJSON order).
// At city scale an equirectangular projection around a reference latitude is
// accurate to well under 1%, which is plenty for "within 50 m of the route".

const R = 6371008.8; // mean Earth radius, metres
const toRad = (d) => (d * Math.PI) / 180;

export function haversine([lng1, lat1], [lng2, lat2]) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function lineLength(coords) {
  let d = 0;
  for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1], coords[i]);
  return d;
}

/** Local planar projection (metres) centred on refLat. */
export function projector(refLat) {
  const kx = (Math.PI / 180) * R * Math.cos(toRad(refLat));
  const ky = (Math.PI / 180) * R;
  return {
    toXY: ([lng, lat]) => [lng * kx, lat * ky],
    toLngLat: ([x, y]) => [x / kx, y / ky],
  };
}

/** Points every `step` metres along the line (always includes both ends). */
export function resample(coords, step = 20) {
  if (coords.length < 2) return coords.slice();
  const out = [coords[0]];
  let carry = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const seg = haversine(a, b);
    if (seg === 0) continue;
    let t = step - carry;
    while (t <= seg) {
      const f = t / seg;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      t += step;
    }
    carry = seg - (t - step);
  }
  const last = coords[coords.length - 1];
  const prev = out[out.length - 1];
  if (prev[0] !== last[0] || prev[1] !== last[1]) out.push(last);
  return out;
}

/** Squared distance from point p to segment ab, all in planar XY. */
export function pointSegDist2([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return cx * cx + cy * cy;
}

export function bbox(coordsList) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const coords of coordsList) {
    for (const [lng, lat] of coords) {
      if (lng < w) w = lng;
      if (lng > e) e = lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
    }
  }
  return [w, s, e, n];
}

/** Grow a bbox by `metres` on every side. */
export function padBbox([w, s, e, n], metres) {
  const dLat = metres / 111320;
  const dLng = metres / (111320 * Math.cos(toRad((s + n) / 2)));
  return [w - dLng, s - dLat, e + dLng, n + dLat];
}

export function inBbox([lng, lat], [w, s, e, n]) {
  return lng >= w && lng <= e && lat >= s && lat <= n;
}

/**
 * Uniform grid over planar segments for fast "what's near this point" lookups.
 * Each item is { a:[x,y], b:[x,y], data }.
 */
export class SegmentGrid {
  constructor(cell = 50) {
    this.cell = cell;
    this.cells = new Map();
  }
  #key(cx, cy) {
    return `${cx}:${cy}`;
  }
  insert(a, b, data) {
    const c = this.cell;
    const x0 = Math.floor(Math.min(a[0], b[0]) / c), x1 = Math.floor(Math.max(a[0], b[0]) / c);
    const y0 = Math.floor(Math.min(a[1], b[1]) / c), y1 = Math.floor(Math.max(a[1], b[1]) / c);
    const item = { a, b, data };
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const k = this.#key(x, y);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(item);
      }
    }
  }
  /** All items within maxDist metres of p (one entry per distinct data), nearest first. */
  within(p, maxDist) {
    const c = this.cell;
    const r = Math.ceil(maxDist / c);
    const cx = Math.floor(p[0] / c), cy = Math.floor(p[1] / c);
    const best = new Map();
    const max2 = maxDist * maxDist;
    for (let x = cx - r; x <= cx + r; x++) {
      for (let y = cy - r; y <= cy + r; y++) {
        for (const it of this.cells.get(this.#key(x, y)) ?? []) {
          const d2 = pointSegDist2(p, it.a, it.b);
          if (d2 > max2) continue;
          const prev = best.get(it.data);
          if (!prev || d2 < prev.d2) best.set(it.data, { item: it, d2 });
        }
      }
    }
    return [...best.values()].sort((a, b) => a.d2 - b.d2).map(({ item, d2 }) => ({ item, dist: Math.sqrt(d2) }));
  }
  /** Nearest item within maxDist metres of p, or null. */
  nearest(p, maxDist) {
    const c = this.cell;
    const r = Math.ceil(maxDist / c);
    const cx = Math.floor(p[0] / c), cy = Math.floor(p[1] / c);
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (let x = cx - r; x <= cx + r; x++) {
      for (let y = cy - r; y <= cy + r; y++) {
        const items = this.cells.get(this.#key(x, y));
        if (!items) continue;
        for (const it of items) {
          const d2 = pointSegDist2(p, it.a, it.b);
          if (d2 <= bestD2) {
            bestD2 = d2;
            best = it;
          }
        }
      }
    }
    return best ? { item: best, dist: Math.sqrt(bestD2) } : null;
  }
}

/** Build a SegmentGrid from a polyline (each segment tagged with `data`). */
export function gridFromLine(coords, proj, cell = 50, data = null) {
  const g = new SegmentGrid(cell);
  for (let i = 1; i < coords.length; i++) g.insert(proj.toXY(coords[i - 1]), proj.toXY(coords[i]), data ?? i);
  return g;
}

/** Fraction of line A's resampled points that lie within `tol` metres of line B. */
export function overlapFraction(a, b, tol = 25) {
  const proj = projector(a[0][1]);
  const g = gridFromLine(b, proj, Math.max(tol, 25));
  const pts = resample(a, 30);
  let near = 0;
  for (const p of pts) if (g.nearest(proj.toXY(p), tol)) near++;
  return pts.length ? near / pts.length : 0;
}

/** Point at distance `frac` along the line, plus a unit normal (planar) there. */
export function offsetPoint(coords, frac, offsetMetres) {
  const proj = projector(coords[0][1]);
  const total = lineLength(coords);
  let target = total * frac;
  for (let i = 1; i < coords.length; i++) {
    const seg = haversine(coords[i - 1], coords[i]);
    if (target <= seg || i === coords.length - 1) {
      const a = proj.toXY(coords[i - 1]);
      const b = proj.toXY(coords[i]);
      const f = seg ? Math.min(1, target / seg) : 0;
      const px = a[0] + (b[0] - a[0]) * f;
      const py = a[1] + (b[1] - a[1]) * f;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len;
      const ny = (b[0] - a[0]) / len;
      return proj.toLngLat([px + nx * offsetMetres, py + ny * offsetMetres]);
    }
    target -= seg;
  }
  return coords[coords.length - 1];
}
