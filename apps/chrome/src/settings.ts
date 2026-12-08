/**
 * What the extension keeps, in `chrome.storage.local`: on this device only,
 * never synced, since one setting is where the person is.
 */
import type { HorizonCoordinates } from "@horizon-time/core";

/** The device's place, as Chrome last gave it. */
export interface Place extends HorizonCoordinates {
  /** When it was last set, in Unix milliseconds. */
  at: number;
}

export interface Settings {
  place: Place | null;
  /**
   * The zone Google Calendar shows its grid in, which its own settings can
   * set apart from the computer's. Empty for the browser's zone.
   */
  timeZone: string;
}

/** How often the service worker asks for the device's place again, for
    someone travelling. The options page says so, from this. */
export const REFRESH_MINUTES = 60;

export const DEFAULT_SETTINGS: Settings = { place: null, timeZone: "" };

const KEY = "settings";

export async function readSettings(): Promise<Settings> {
  const stored = (await chrome.storage.local.get(KEY))[KEY] as
    Partial<Settings> | undefined;
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function writeSettings(change: Partial<Settings>): Promise<void> {
  await chrome.storage.local.set({
    [KEY]: { ...(await readSettings()), ...change },
  });
}

export function onSettingsChanged(listener: (settings: Settings) => void) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && KEY in changes)
      listener({
        ...DEFAULT_SETTINGS,
        ...(changes[KEY].newValue as Partial<Settings> | undefined),
      });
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
export interface CalendarClock {
  offsetMinutes: number;
  agrees: boolean;
  at: number;
}

const CLOCK_KEY = "calendarClock";

export async function readCalendarClock(): Promise<CalendarClock | null> {
  return ((await chrome.storage.local.get(CLOCK_KEY))[CLOCK_KEY] ??
    null) as CalendarClock | null;
}

export const writeCalendarClock = (clock: CalendarClock) =>
  chrome.storage.local.set({ [CLOCK_KEY]: clock });

export function onCalendarClockChanged(
  listener: (clock: CalendarClock | null) => void,
) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && CLOCK_KEY in changes)
      listener((changes[CLOCK_KEY].newValue ?? null) as CalendarClock | null);
  });
}

/** Messages the extension's pages and scripts send its service worker. */
export type Message = { type: "open-options" } | { type: "refresh-location" };

/** What the offscreen document answers a request for the device's place. */
export type LocationReply =
  | { ok: true; latitude: number; longitude: number }
  | { ok: false; error: string };
