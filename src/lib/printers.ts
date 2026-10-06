import fs from "fs";
import path from "path";
import { z } from "zod/v4";

const SubLocationSchema = z.object({
  name: z.string(),
  unit_type: z.string().nullable(),
});

const LocationSchema = z.object({
  name: z.string(),
  unit_type: z.string().nullable(),
  sub_locations: z.array(SubLocationSchema).optional(),
});

const BuildingDataSchema = z.object({
  building_name: z.string(),
  shortcode: z.string(),
  bulk: z.boolean(),
  lat: z.number(),
  lng: z.number(),
  locations: z.array(LocationSchema),
  category: z.string(),
  subcategory: z.string().optional(),
});

const BuildingsDataSchema = z.array(BuildingDataSchema);

export const PrinterLocationSchema = z.object({
  buildingCode: z.string(),
  buildingName: z.string(),
  locations: z.array(LocationSchema),
  bulk: z.boolean(),
  lat: z.number(),
  lng: z.number(),
  category: z.string(),
  subcategory: z.string().optional(),
});

export type Location = z.infer<typeof LocationSchema>;
export type PrinterLocation = z.infer<typeof PrinterLocationSchema>;

let cachedPrinterLocations: PrinterLocation[] | null = null;

export async function getPrinterLocations(): Promise<PrinterLocation[]> {
  if (cachedPrinterLocations) {
    return cachedPrinterLocations;
  }

  const jsonPath = path.join(
    process.cwd(),
    "data",
    "gw-printer-locations.json",
  );
  const fileContents = await fs.promises.readFile(jsonPath, "utf8");

  const buildingsData = BuildingsDataSchema.parse(JSON.parse(fileContents));
  const locations: PrinterLocation[] = buildingsData.map((building) => ({
    buildingCode: building.shortcode,
    buildingName: building.building_name,
    locations: building.locations,
    bulk: building.bulk,
    lat: building.lat,
    lng: building.lng,
    category: building.category,
    subcategory: building.subcategory,
  }));

  cachedPrinterLocations = locations;
  return locations;
}
