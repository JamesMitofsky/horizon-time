import {
  fetchOverpassAmenity,
  OverpassAmenity,
  OverpassResult,
  DEFAULT_RADIUS_MILES,
} from "@/lib/overpass";

export type BikeParking = OverpassAmenity;
export type BikeParkingResult = OverpassResult;

export function getBikeParkingWithinRadius(
  radiusMiles: number = DEFAULT_RADIUS_MILES,
): Promise<BikeParkingResult> {
  return fetchOverpassAmenity({
    amenity: "bicycle_parking",
    radiusMiles,
  });
}
