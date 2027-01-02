const EARTH_RADIUS_M = 6371008.8;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceMeters(a: [number, number], b: [number, number]): number {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polylineLengthMeters(points: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineDistanceMeters(points[i - 1], points[i]);
  }
  return total;
}

/** Approximate spherical polygon area (m²) for WGS 84 rings. */
export function polygonAreaSquareMeters(points: [number, number][]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [lon1, lat1] = points[i];
    const [lon2, lat2] = points[(i + 1) % points.length];
    sum += toRad(lon2 - lon1) * (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((sum * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(meters)} m`;
  }
  return `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(meters / 1000)} km`;
}

export function formatArea(squareMeters: number): string {
  if (squareMeters < 1_000_000) {
    return `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(squareMeters / 10_000)} ha`;
  }
  return `${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(squareMeters / 1_000_000)} km²`;
}

/** Format ISO YYYY-MM-DD as DD/MM/YYYY without timezone shift. */
export function formatDateAr(isoDate?: string | null): string {
  if (!isoDate) return "—";
  const part = isoDate.slice(0, 10);
  const pieces = part.split("-");
  if (pieces.length !== 3) return isoDate;
  return `${pieces[2]}/${pieces[1]}/${pieces[0]}`;
}

export function formatShortDateAr(isoDate?: string | null): string {
  if (!isoDate) return "—";
  const part = isoDate.slice(0, 10);
  const pieces = part.split("-");
  if (pieces.length !== 3) return isoDate;
  return `${pieces[2]}/${pieces[1]}`;
}

export function formatCoordAr(lat: number, lon: number): string {
  const fmt = (val: number) =>
    new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(
      Math.abs(val),
    );
  const latDir = lat < 0 ? "S" : "N";
  const lonDir = lon < 0 ? "O" : "E";
  return `${fmt(lat)}° ${latDir}, ${fmt(lon)}° ${lonDir}`;
}

export function formatNumberAr(value: number | null | undefined, maxDecimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: maxDecimals }).format(value);
}

export function formatUnitDisplay(unit: string): string {
  if (unit === "degC") return "°C";
  return unit;
}

export function computeFeatureBbox(geometry: GeoJSON.Geometry): [number, number, number, number] | null {
  const xs: number[] = [];
  const ys: number[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      if (node.length >= 2 && typeof node[0] === "number" && typeof node[1] === "number") {
        xs.push(node[0]);
        ys.push(node[1]);
      } else {
        for (const item of node) walk(item);
      }
    }
  };
  if ("coordinates" in geometry) {
    walk(geometry.coordinates);
  }
  if (!xs.length) return null;
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
