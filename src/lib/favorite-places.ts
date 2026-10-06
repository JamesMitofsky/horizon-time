import fs from "fs";
import path from "path";
import { z } from "zod/v4";

const PlaceSchema = z.object({
  name: z.string(),
  city: z.string(),
  country: z.string(),
  categories: z.array(z.string()),
  notes: z.string().optional(),
  address: z.string().optional(),
  url: z.string().optional(),
  visits: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  priority: z.number().optional(),
  // Private — never sent to client (not in PublicPlaceSchema).
  dateGone: z.string().optional(),
});

export type Place = z.infer<typeof PlaceSchema>;

// Allowlist of fields safe to ship to the browser. Any new column added to
// PlaceSchema is server-only by default until explicitly added here.
const PublicPlaceSchema = PlaceSchema.pick({
  name: true,
  city: true,
  country: true,
  categories: true,
  notes: true,
  address: true,
  url: true,
  visits: true,
  latitude: true,
  longitude: true,
  priority: true,
});

export type PublicPlace = z.infer<typeof PublicPlaceSchema>;

export function toPublicPlace(place: Place): PublicPlace {
  return PublicPlaceSchema.parse(place);
}

const PlacesFileSchema = z.object({ places: z.array(PlaceSchema) });

export function getFavoritePlaces(): Place[] {
  const jsonPath = path.join(process.cwd(), "favorite-places.json");
  const raw = fs.readFileSync(jsonPath, "utf-8");
  return PlacesFileSchema.parse(JSON.parse(raw)).places;
}
