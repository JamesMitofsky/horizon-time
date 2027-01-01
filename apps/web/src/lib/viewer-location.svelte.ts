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
import { ApproximateLocationReply } from "./api-replies";
import { formatCoordinates, roundForSharing } from "./coordinates";
import {
  forgetPlace,
  rememberPlace,
  rememberedDevicePlace,
} from "./remembered-place";
import { APPROXIMATE_LOCATION_PATH } from "./routes";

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
let zones: Promise<typeof import("./time-zone-at")> | null = null;
const timeZones = () => (zones ??= import("./time-zone-at"));

interface Options {
  /** The place a shared moment was read at, and the zone it was sent in, to
      open on instead. */
  shared?: Place & { timeZone: string };
  /** Called after the place changes, for a caller that recomputes from it
      imperatively rather than by deriving. */
  onchange?: () => void;
  /** False for a caller that needs only the place, not its zone — the
      page's sky, which is drawn from coordinates alone. It then never loads
      the zone map, and never waits on it before it has a place; `timeZone`
      stays the browser's. */
  withTimeZone?: boolean;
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
  #withTimeZone: boolean;

  constructor({ shared, onchange, withTimeZone = true }: Options = {}) {
    this.#onchange = onchange ?? (() => {});
    this.#withTimeZone = withTimeZone;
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
     a place under the browser's zone — unless the caller has no use for the
     zone (`withTimeZone`), when the place lands at once. */
  async #set(latitude: number, longitude: number, source: LocationSource) {
    const timeZoneAt = this.#withTimeZone
      ? (await timeZones()).timeZoneAt
      : null;
    /* The reader may have used `locate` while the zone was being fetched. */
    if (source === "approximate" && this.source !== "unknown") return;
    this.place = {
      latitude: roundForSharing(latitude),
      longitude: roundForSharing(longitude),
    };
    this.source = source;
    this.timeZone = timeZoneAt?.(latitude, longitude) ?? BROWSER_TIME_ZONE;
    /* The reader's own place is kept on the device (lib/remembered-place):
       for the next visit's first paint, and, where it is the device's own,
       to open on again. A shared link's is the sender's. */
    if (source === "device" || source === "approximate")
      rememberPlace(this.place, source);
    this.#onchange();
  }

  /* What the browser says of this site's use of the device's location:
     `granted` while its grant stands, `denied` once the reader has refused
     or withdrawn it, and `prompt` where asking would prompt — never asked,
     or a grant that has lapsed. Reading it never prompts. Null wherever the
     Permissions API can't say: an older runtime has no
     `navigator.permissions`, and some reject the `geolocation` name. */
  async #devicePermission(): Promise<PermissionState | null> {
    try {
      const status = await navigator.permissions.query({
        name: "geolocation",
      });
      return status.state;
    } catch {
      return null;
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
    if (this.#withTimeZone) void timeZones();
    const coords = await this.#devicePosition();
    this.locating = false;
    if (coords) await this.#set(coords.latitude, coords.longitude, "device");
    else this.locateFailed = true;
  };

  /** Opens on the reader's own sky without asking them anything: the
      device's location where they have already allowed it, on this visit or
      any before, and otherwise their IP's — fetched rather than asked for
      with the geolocation API, which would prompt before the reader has done
      anything. Any failure (local dev, an unplaceable address, a network
      error) leaves the place unknown, for the reader to supply with
      `locate`. A shared link already says whose sky to use. Call from `onMount`; returns its cleanup. */
  find(): () => void {
    if (this.source !== "unknown") return () => {};
    const controller = new AbortController();
    this.finding = true;
    if (this.#withTimeZone) void timeZones();
    this.#find(controller.signal).finally(() => (this.finding = false));
    return () => controller.abort();
  }

  async #find(signal: AbortSignal) {
    const permission = await this.#devicePermission();
    if (signal.aborted) return;
    /* A place the reader's device gave on an earlier visit is theirs to open
       on, unless they have refused the site the device's location since:
       then they have taken their say back, and the site lets go of it too. */
    if (permission === "denied") forgetPlace();
    else {
      const remembered = rememberedDevicePlace();
      if (remembered)
        await this.#set(remembered.latitude, remembered.longitude, "device");
    }
    /* A fresh fix where it can be had without prompting. Where it can't — a
       lapsed grant, or a browser that won't say — the remembered place
       stands rather than the reader being asked again, and with no place
       remembered the IP's guess is next. A device that was allowed but can't
       place itself now (no fix, a timeout) is treated the same way: that
       failure wasn't asked for, so it isn't reported as `locateFailed`. */
    if (permission === "granted") {
      this.locating = true;
      const coords = await this.#devicePosition();
      this.locating = false;
      if (signal.aborted) return;
      if (coords) {
        await this.#set(coords.latitude, coords.longitude, "device");
        return;
      }
    }
    if (this.source !== "unknown") return;
    const guess = await fetch(APPROXIMATE_LOCATION_PATH, { signal })
      .then(async (response) =>
        response.status === 200
          ? (ApproximateLocationReply.safeParse(await response.json()).data ??
            null)
          : null,
      )
      .catch(() => null);
    /* The reader may have used `locate` while the guess was out. */
    if (!guess || this.source !== "unknown") return;
    this.#approximateCity = guess.city;
    await this.#set(guess.latitude, guess.longitude, "approximate");
  }
}
