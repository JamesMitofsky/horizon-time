/**
 * What the extension keeps, in `chrome.storage.local`: on this device only,
 * never synced, since one setting is where the person is.
 */
import { HorizonCoordinatesSchema } from "@horizon-time/core";
import * as z from "zod/mini";

/** The device's place, as Chrome last gave it, with when it was last set in
    Unix milliseconds (`at`). */
const PlaceSchema = z.extend(HorizonCoordinatesSchema, { at: z.number() });
export type Place = z.infer<typeof PlaceSchema>;

/* Storage holds whatever an earlier build wrote, so what's read is checked
   field by field, a field that doesn't check out falling back to its
   default (`catch`), rather than trusted to be today's shape. */
const SettingsSchema = z.object({
  place: z.catch(z.nullable(PlaceSchema), null),
  /** The zone Google Calendar shows its grid in, which its own settings can
      set apart from the computer's. Empty for the browser's zone. */
  timeZone: z.catch(z.string(), ""),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** How often the service worker asks for the device's place again, for
    someone travelling. The options page says so, from this. */
export const REFRESH_MINUTES = 60;

export const DEFAULT_SETTINGS: Settings = { place: null, timeZone: "" };

const KEY = "settings";

const parseSettings = (value: unknown): Settings =>
  SettingsSchema.safeParse(value).data ?? DEFAULT_SETTINGS;

export async function readSettings(): Promise<Settings> {
  return parseSettings((await chrome.storage.local.get(KEY))[KEY]);
}

export async function writeSettings(change: Partial<Settings>): Promise<void> {
  await chrome.storage.local.set({
    [KEY]: { ...(await readSettings()), ...change },
  });
}

export function onSettingsChanged(listener: (settings: Settings) => void) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && KEY in changes)
      listener(parseSettings(changes[KEY]?.newValue));
  });
}

/**
 * Coordinates to two decimal places, about a kilometre: the apps ask for no
 * finer a place, and the sun's crossings move by seconds across it.
 */
export const coarsen = (value: number) => Math.round(value * 100) / 100;

/**
 * What the content script last learned of Calendar's own clock from its now
 * line: how far ahead of UTC its zone runs, in minutes, and whether that
 * agrees with the zone set here. The options page points at the zones that
 * would agree. Null where Calendar showed no now line to read.
 */
const CalendarClockSchema = z.object({
  offsetMinutes: z.number(),
  agrees: z.boolean(),
  at: z.number(),
});
export type CalendarClock = z.infer<typeof CalendarClockSchema>;

const CLOCK_KEY = "calendarClock";

const parseCalendarClock = (value: unknown): CalendarClock | null =>
  CalendarClockSchema.safeParse(value).data ?? null;

export async function readCalendarClock(): Promise<CalendarClock | null> {
  return parseCalendarClock(
    (await chrome.storage.local.get(CLOCK_KEY))[CLOCK_KEY],
  );
}

export const writeCalendarClock = (clock: CalendarClock) =>
  chrome.storage.local.set({ [CLOCK_KEY]: clock });

export function onCalendarClockChanged(
  listener: (clock: CalendarClock | null) => void,
) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && CLOCK_KEY in changes)
      listener(parseCalendarClock(changes[CLOCK_KEY]?.newValue));
  });
}

/** Messages the extension's pages and scripts send its service worker. */
export type Message = { type: "open-options" } | { type: "refresh-location" };

/** What the offscreen document answers a request for the device's place. */
export type LocationReply =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; error: string };
