import { z } from "zod/v4";

export const OverpassAmenitySchema = z.object({
  id: z.number(),
  lat: z.number(),
  lon: z.number(),
  tags: z.record(z.string(), z.string()).optional(),
});

export type OverpassAmenity = z.infer<typeof OverpassAmenitySchema>;

const OverpassResponseSchema = z.object({
  elements: z.array(OverpassAmenitySchema).default([]),
});

export const WHITE_HOUSE_LAT = 38.8951;
export const WHITE_HOUSE_LNG = -77.0369;
export const DEFAULT_RADIUS_MILES = 3;

const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
];

const TIMEOUT_MS = 30000;

function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface OverpassResult {
  items: OverpassAmenity[];
  fetchedAt: string;
}

interface FetchOptions {
  amenity: string;
  radiusMiles?: number;
  centerLat?: number;
  centerLng?: number;
}

export async function fetchOverpassAmenity({
  amenity,
  radiusMiles = DEFAULT_RADIUS_MILES,
  centerLat = WHITE_HOUSE_LAT,
  centerLng = WHITE_HOUSE_LNG,
}: FetchOptions): Promise<OverpassResult> {
  const radiusMeters = radiusMiles * 1609.34;
  const query = `[out:json][timeout:25];node[amenity=${amenity}](around:${radiusMeters},${centerLat},${centerLng});out body;`;
  const queryParam = `?data=${encodeURIComponent(query)}`;
  const tag = `[overpass:${amenity}]`;
  const overallStart = Date.now();

  console.log(
    `${tag} starting; radius=${radiusMiles}mi center=${centerLat},${centerLng}`,
  );

  const errors: string[] = [];
  for (const endpoint of ENDPOINTS) {
    const attemptStart = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      // No `User-Agent` identifying us to Overpass: this runs in the browser
      // (the map island is `client:only`), and `User-Agent` is a forbidden
      // header name, so fetch drops any value we set. `Referer` carries the
      // origin instead. Move this fetch server-side and the header starts
      // working — Overpass's usage policy asks for name, URL, and a contact.
      const res = await fetch(endpoint + queryParam, {
        headers: {
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      const elapsed = Date.now() - attemptStart;

      if (!res.ok) {
        const snippet = (await res.text()).slice(0, 200).replace(/\s+/g, " ");
        const msg = `HTTP ${res.status} from ${endpoint} in ${elapsed}ms — ${snippet}`;
        console.warn(`${tag} ${msg}`);
        errors.push(msg);
        continue;
      }

      const data = await res.json();
      const parsed = OverpassResponseSchema.safeParse(data);
      if (!parsed.success) {
        const msg = `invalid response shape from ${endpoint}: ${parsed.error.message}`;
        console.warn(`${tag} ${msg}`);
        errors.push(msg);
        continue;
      }
      const raw = parsed.data.elements;
      const filtered = raw.filter(
        (el) =>
          haversineDistance(centerLat, centerLng, el.lat, el.lon) <=
          radiusMeters,
      );
      const fetchedAt = new Date().toISOString();
      console.log(
        `${tag} OK ${endpoint} in ${elapsed}ms — raw=${raw.length} filtered=${filtered.length} (total=${Date.now() - overallStart}ms) fetchedAt=${fetchedAt}`,
      );
      return { items: filtered, fetchedAt };
    } catch (err) {
      clearTimeout(timeoutId);
      const elapsed = Date.now() - attemptStart;
      const isAbort = err instanceof Error && err.name === "AbortError";
      const msg = isAbort
        ? `timeout after ${elapsed}ms from ${endpoint}`
        : `fetch error from ${endpoint} in ${elapsed}ms — ${err instanceof Error ? err.message : String(err)}`;
      console.warn(`${tag} ${msg}`);
      errors.push(msg);
    }
  }

  const totalElapsed = Date.now() - overallStart;
  const summary = `${tag} all endpoints failed in ${totalElapsed}ms: ${errors.join(" | ")}`;
  console.error(summary);
  throw new Error(summary);
}
