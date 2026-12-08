/**
 * The reading on the toolbar button, with no DOM, for the service worker.
 * A badge holds about four characters, so it shows the reading's count and
 * no label (`2:32`), coloured for the phase it falls in: the daytime's two
 * labels in the gutter's sunrise amber, the nighttime's in its night blue.
 * At ten hours or more, past what four characters hold, it's the hours
 * alone (`10h`).
 */
import type { HorizonTime } from "@horizon-time/core";

export const DAY_COLOUR = "#c47a1f";
export const NIGHT_COLOUR = "#46507a";

export function badgeFor(reading: HorizonTime | null): {
  text: string;
  colour: string;
} {
  if (!reading) return { text: "", colour: NIGHT_COLOUR };
  const daytime = reading.label === "pastrise" || reading.label === "tilset";
  const hours = Math.floor(reading.seconds / 3600);
  return {
    text: reading.display.length <= 4 ? reading.display : `${hours}h`,
    colour: daytime ? DAY_COLOUR : NIGHT_COLOUR,
  };
}
