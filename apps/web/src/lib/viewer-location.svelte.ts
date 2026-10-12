/**
 * Whose sky the readings are taken under, shared by every page that reads
 * Horizon Time live: their device's own location once they have let the site
 * use it, and their rough location from their IP until then — or, on a page
 * opened from a shared moment, the sender's. Until one of those is known there is no place at all,
 * rather than a stand-in: a reading taken under someone else's sky would look
 * like the reader's own and be quietly wrong.
 *
 * The place also names the zone its wall-clock times are read in, so the
 * clock beside a reading is the one on the wall where the sky is — not
 * wherever the reader's device happens to be set to.
 */
import { formatCoordinates, roundForSharing } from "@/lib/coordinates";
import { rememberPlace } from "@/lib/remembered-place";
import { APPROXIMATE_LOCATION_PATH } from "@/lib/routes";

export type LocationSource = "unknown" | "approximate" | "device" | "shared";

export interface Place {
  latitude: number;
  longitude: number;
}

/** The zone the browser itself is set to. */
const BROWSER_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/* The lookup from a place to its zone carries a map of every zone's shape,
   the better part of the script a live page would otherwise have to download
   before it could show anything. Loaded on its own instead, and only once a
   look for the place is under way, so it comes down alongside the lookup of
   the place rather than ahead of the page's first reading. Started once and
   kept, as a module is. */
let zones: Promise<typeof import("@/lib/time-zone-at")> | null = null;
const timeZones = () => (zones ??= import("@/lib/time-zone-at"));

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
  /** Whether the quiet look for the place that `find` starts is still out —
      while it is, an unknown place is not yet worth remarking on. True from
      the start wherever the look is to come (see the constructor), so a page
      is never, even for a frame, drawn as having looked and found nothing. */
  finding = $state(false);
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
    /* Every page that opens on an unknown place calls `find` as it mounts. */
    this.finding = this.source === "unknown";
  }

  /** Names the place the readings are for, or null while there is none. A
      guess from the IP is named by the city it came with; the device's own
      location and a shared place by their coordinates (see
      `formatCoordinates`), which are what the readings are actually taken
      at — no lookup to name them, so the device's never leaves it. */
  label = $derived.by(() => {
    if (!this.place) return null;
    if (this.source === "approximate")
      return `~${this.#approximateCity ?? "your area"}`;
    return formatCoordinates(this.place.latitude, this.place.longitude);
  });

  /* No range check on what is set: the coordinates only ever come from the
     device's geolocation, or the location route and a shared link's moment,
     both of which validate what they hand over. The place and its zone land
     together, once the zone can be looked up, so no reading is ever taken in
     a place under the browser's zone. */
  async #set(latitude: number, longitude: number, source: LocationSource) {
    const { timeZoneAt } = await timeZones();
    /* The reader may have used `locate` while the zone was being fetched. */
    if (source === "approximate" && this.source !== "unknown") return;
    this.place = {
      latitude: roundForSharing(latitude),
      longitude: roundForSharing(longitude),
    };
    this.source = source;
    this.timeZone = timeZoneAt(latitude, longitude) ?? BROWSER_TIME_ZONE;
    /* The reader's own place is kept on the device for the next visit's first
       paint (lib/remembered-place); a shared link's is the sender's. */
    if (source !== "shared") rememberPlace(this.place);
    this.#onchange();
  }

  /* Whether the reader has already let this site use the device's location.
     The browser keeps that grant itself — across pages and sessions, for as
     long as the reader leaves it — so it is read back from there rather than
     remembered here, and withdrawing it in the browser's settings is all it
     takes to stop. Reading it never prompts. False wherever the Permissions
     API can't say: an older runtime has no `navigator.permissions`, and some
     reject the `geolocation` name. */
  async #deviceAllowed() {
    try {
      const status = await navigator.permissions.query({
        name: "geolocation",
      });
      return status.state === "granted";
    } catch {
      return false;
    }
  }

  /** The device's position, or null where it can't be had. Prompts for
      permission unless the reader has already answered. */
  #devicePosition() {
    return new Promise<GeolocationCoordinates | null>((resolve) => {
      if (!("geolocation" in navigator)) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (position) => resolve(position.coords),
        () => resolve(null),
        { maximumAge: 10 * 60 * 1000, timeout: 15000 },
      );
    });
  }

  /** Asks for the device's location, which prompts for permission — so only
      ever on the reader's say. */
  locate = async () => {
    this.locating = true;
    this.locateFailed = false;
    void timeZones();
    const coords = await this.#devicePosition();
    this.locating = false;
    if (coords) await this.#set(coords.latitude, coords.longitude, "device");
    else this.locateFailed = true;
  };

  /** Opens on the reader's own sky without asking them anything: the
      device's location where they have already allowed it, and otherwise
      their IP's — fetched rather than asked for with the geolocation API,
      which would prompt before the reader has done anything. Any failure
      (local dev, an unplaceable address, a network error) leaves the place
      unknown, for the reader to supply with `locate`. A shared link already
      says whose sky to use. Call from `onMount`; returns its cleanup. */
  find(): () => void {
    if (this.source !== "unknown") return () => {};
    const controller = new AbortController();
    this.finding = true;
    void timeZones();
    this.#find(controller.signal).finally(() => (this.finding = false));
    return () => controller.abort();
  }

  async #find(signal: AbortSignal) {
    /* A device that was allowed but can't place itself now (no fix, a
       timeout) falls through to the IP guess, as if never allowed: that
       failure wasn't asked for, so it isn't reported as `locateFailed`. */
    if (await this.#deviceAllowed()) {
      this.locating = true;
      const coords = await this.#devicePosition();
      this.locating = false;
      if (signal.aborted) return;
      if (coords) {
        await this.#set(coords.latitude, coords.longitude, "device");
        return;
      }
    }
    const guess: {
      latitude: number;
      longitude: number;
      city: string | null;
    } | null = await fetch(APPROXIMATE_LOCATION_PATH, { signal })
      .then((response) => (response.status === 200 ? response.json() : null))
      .catch(() => null);
    /* The reader may have used `locate` while the guess was out. */
    if (!guess || this.source !== "unknown") return;
    this.#approximateCity = guess.city;
    await this.#set(guess.latitude, guess.longitude, "approximate");
  }
}
