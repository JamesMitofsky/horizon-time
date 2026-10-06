// Shared category → color map. Used by both the map pins (map-icons.ts) and the
// filter chips (FavoritePlacesClient) so the two stay in sync. Kept dependency-free
// (no leaflet) so importing it into the client bundle doesn't drag leaflet along.
export const CATEGORY_COLORS: Record<string, string> = {
  Bakery: "#b45309",
  Café: "#92400e",
  "Coffee Roaster": "#7c2d12",
  Restaurant: "#b91c1c",
  Bar: "#7e22ce",
  Museum: "#a16207",
  "Green space": "#15803d",
  Library: "#4338ca",
  "Study space": "#1d4ed8",
  "Site seeing": "#0f766e",
  Run: "#be123c",
  Activity: "#c2410c",
};

export const DEFAULT_CATEGORY_COLOR = "#374151";

export function getCategoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? DEFAULT_CATEGORY_COLOR;
}
