/**
 * Whose sky the readings are taken under, shared by every page that reads
 * Horizon Time live: the site's home until something better is known, then
 * the reader's rough location from their IP, or their device's own when they
 * ask for it — or, on a page opened from a shared moment, the sender's.
 */
import { homeCoordinates, homePlace } from "@/constants";
import { formatCoordinates, roundForSharing } from "@/lib/horizon-moment";

export type LocationSource = "default" | "approximate" | "device" | "shared";

interface Place {
  latitude: number;
  longitude: number;
}

interface Options {
  /** The place a shared moment was read at, to open on instead. */
  shared?: Place;
  /** Called after the coordinates change, for a caller that recomputes from
      them imperatively rather than by deriving. */
  onchange?: () => void;
}

export class ViewerLocation {
  latitude = $state(0);
  longitude = $state(0);
  /* Where the coordinates came from. Only the home default may be replaced by
     the IP guess: once the reader has used the device's location, a slow guess
     arriving afterwards must not overwrite it, and a shared link's place is
     part of what the link says. */
  source = $state<LocationSource>("default");
  locating = $state(false);
  locateFailed = $state(false);
  #approximateCity = $state<string | null>(null);
  #onchange: () => void;

  constructor({ shared, onchange }: Options = {}) {
    this.#onchange = onchange ?? (() => {});
    this.latitude = shared?.latitude ?? homeCoordinates.latitude;
    this.longitude = shared?.longitude ?? homeCoordinates.longitude;
    this.source = shared ? "shared" : "default";
  }

  /** Names the place the readings are for. A shared place is named by its
      coordinates (see `formatCoordinates`); home keeps its name, since that
      one is the site's. */
  label = $derived.by(() => {
    if (this.source === "device") return "Your location";
    if (this.source === "approximate")
      return `~${this.#approximateCity ?? "your area"}`;
    if (
      this.source === "shared" &&
      (this.latitude !== homeCoordinates.latitude ||
        this.longitude !== homeCoordinates.longitude)
    )
      return formatCoordinates(this.latitude, this.longitude);
    return homePlace;
  });

  /* No range check on what is set: the coordinates only ever come from the
     site's own constants, the device's geolocation, or the location route and
     a shared link's moment, both of which validate what they hand over. */
  #set(latitude: number, longitude: number, source: LocationSource) {
    this.latitude = roundForSharing(latitude);
    this.longitude = roundForSharing(longitude);
    this.source = source;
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

  /** Opens on the reader's own sky rather than the site's home where the IP
      can be placed. Fetched rather than asked for with the geolocation API,
      because that prompts for permission before the reader has done anything.
      Any failure (local dev, an unplaceable address, a network error) leaves
      the home default in place. A shared link already says whose sky to use.
      Call from `onMount`; returns its cleanup. */
  approximate(): () => void {
    if (this.source !== "default") return () => {};
    const controller = new AbortController();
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
          if (!guess || this.source !== "default") return;
          this.#approximateCity = guess.city;
          this.#set(guess.latitude, guess.longitude, "approximate");
        },
      )
      .catch(() => {});
    return () => controller.abort();
  }
}
