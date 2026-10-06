/**
 * Whose sky the readings are taken under, shared by every page that reads
 * Horizon Time live: the reader's rough location from their IP, or their
 * device's own when they ask for it — or, on a page opened from a shared
 * moment, the sender's. Until one of those is known there is no place at all,
 * rather than a stand-in: a reading taken under someone else's sky would look
 * like the reader's own and be quietly wrong.
 *
 * The place also names the zone its wall-clock times are read in, so the
 * clock beside a reading is the one on the wall where the sky is — not
 * wherever the reader's device happens to be set to.
 */
import tzLookup from "@photostructure/tz-lookup";
import {
  formatCoordinates,
  isTimeZone,
  roundForSharing,
} from "@/lib/horizon-moment";

export type LocationSource = "unknown" | "approximate" | "device" | "shared";

export interface Place {
  latitude: number;
  longitude: number;
}

/** The zone the browser itself is set to. */
const BROWSER_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The zone in force at a place, looked up from its coordinates on the device
    itself, so the place never leaves it. Falls back to the browser's zone for
    a name this runtime's `Intl` doesn't know, which an older one may not. */
function timeZoneAt(latitude: number, longitude: number) {
  try {
    const zone = tzLookup(latitude, longitude);
    return isTimeZone(zone) ? zone : BROWSER_TIME_ZONE;
  } catch {
    return BROWSER_TIME_ZONE;
  }
}

interface Options {
  /** The place a shared moment was read at, and the zone it was sent in, to
      open on instead. */
  shared?: Place & { timeZone: string };
  /** Called after the place changes, for a caller that recomputes from it
      imperatively rather than by deriving. */
  onchange?: () => void;
}

export class ViewerLocation {
  /** Where the readings are taken, or null until anywhere is known. */
  place = $state<Place | null>(null);
  /* Where the place came from. Only an unknown place may be filled by the IP
     guess: once the reader has used the device's location, a slow guess
     arriving afterwards must not overwrite it, and a shared link's place is
     part of what the link says. */
  source = $state<LocationSource>("unknown");
  /** The zone wall-clock times are read in: the place's own, or a shared
      moment's, and the browser's until there is a place. */
  timeZone = $state(BROWSER_TIME_ZONE);
  /** Whether the IP guess is still out — while it is, an unknown place is
      not yet worth remarking on. */
  approximating = $state(false);
  locating = $state(false);
  locateFailed = $state(false);
  #approximateCity = $state<string | null>(null);
  #onchange: () => void;

  constructor({ shared, onchange }: Options = {}) {
    this.#onchange = onchange ?? (() => {});
    if (shared) {
      this.place = { latitude: shared.latitude, longitude: shared.longitude };
      this.source = "shared";
      this.timeZone = shared.timeZone;
    }
  }

  /** Names the place the readings are for, or null while there is none. A
      shared place is named by its coordinates (see `formatCoordinates`). */
  label = $derived.by(() => {
    if (this.source === "device") return "Your location";
    if (this.source === "approximate")
      return `~${this.#approximateCity ?? "your area"}`;
    if (this.source === "shared" && this.place)
      return formatCoordinates(this.place.latitude, this.place.longitude);
    return null;
  });

  /* No range check on what is set: the coordinates only ever come from the
     device's geolocation, or the location route and a shared link's moment,
     both of which validate what they hand over. */
  #set(latitude: number, longitude: number, source: LocationSource) {
    this.place = {
      latitude: roundForSharing(latitude),
      longitude: roundForSharing(longitude),
    };
    this.source = source;
    this.timeZone = timeZoneAt(latitude, longitude);
    this.#onchange();
  }

  /** Asks for the device's location, which prompts for permission — so only
      ever on the reader's say. */
  locate = () => {
    if (!("geolocation" in navigator)) {
      this.locateFailed = true;
      return;
    }
    this.locating = true;
    this.locateFailed = false;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.locating = false;
        this.#set(
          position.coords.latitude,
          position.coords.longitude,
          "device",
        );
      },
      () => {
        this.locating = false;
        this.locateFailed = true;
      },
      { maximumAge: 10 * 60 * 1000, timeout: 15000 },
    );
  };

  /** Opens on the reader's own sky where the IP can be placed. Fetched rather
      than asked for with the geolocation API, because that prompts for
      permission before the reader has done anything. Any failure (local dev,
      an unplaceable address, a network error) leaves the place unknown, for
      the reader to supply with `locate`. A shared link already says whose sky
      to use. Call from `onMount`; returns its cleanup. */
  approximate(): () => void {
    if (this.source !== "unknown") return () => {};
    const controller = new AbortController();
    this.approximating = true;
    fetch("/api/approximate-location", { signal: controller.signal })
      .then((response) => (response.status === 200 ? response.json() : null))
      .then(
        (
          guess: {
            latitude: number;
            longitude: number;
            city: string | null;
          } | null,
        ) => {
          if (!guess || this.source !== "unknown") return;
          this.#approximateCity = guess.city;
          this.#set(guess.latitude, guess.longitude, "approximate");
        },
      )
      .catch(() => {})
      .finally(() => (this.approximating = false));
    return () => controller.abort();
  }
}
