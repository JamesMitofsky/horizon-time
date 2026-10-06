/** @jsxImportSource react */
// The city guide's popup body, lifted out of the coffee tracker's
// `packages/ui/src/components/cafe-map/CafeMap.tsx` — `GuidePopupBody` and the
// two chips it renders, verbatim. In the tracker they sit inside the map
// module, since the map is the only thing that mounts them; here the map is
// what didn't come, so the body is its own file.
//
// Two changes, both about things the map brought with it:
//
//   - `effectiveHours(cafe)` became `cafe.hours`. That helper swaps in a second
//     schedule on days the U.S. House is in session, which exactly one cafe in
//     the guide needs (it is inside a House office building) — bringing it would
//     have meant bringing the 2026 House calendar for a cafe that isn't here.
//   - With it went `GuidePopupBody`'s `hours ? … : null` guards. `effectiveHours`
//     always returned a `CafeHours`, so those branches were unreachable in the
//     tracker too; reading `cafe.hours` directly makes that plain.
//
// `now` is untouched. In the guide it is the position of the hour slider under
// the map — drag it and every pin and this popup re-read their open state at
// that time — and the popup never knew where the value came from.
import { ClockIcon, WifiHighIcon, WifiSlashIcon } from "@phosphor-icons/react";
import { HoursMini } from "./HoursMini";
import {
  intervalForDay,
  isOpenAt,
  parseDailyHours,
  resolveWifiHours,
} from "./hours";
import {
  CLOSED_CHIP,
  MUTED_TEXT,
  OPEN_CHIP,
  WIFI_CHIP,
  WIFI_OFF_CHIP,
} from "./map-palette";
import type { Cafe, TimePoint } from "./types";

/** "2h left", "1h left", or "<1h left" until close. */
function moreHoursLabel(minutesUntilClose: number): string {
  if (minutesUntilClose < 60) return "<1h left";
  const h = Math.round(minutesUntilClose / 60);
  return `${h}h left`;
}

// When open we show just the remaining-time text (no literal "Open" — the green
// clock icon already reads as open). When closed we show "Closed".
function OpenChip({
  open,
  minutesUntilClose,
}: {
  open: boolean;
  minutesUntilClose: number | null;
}) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "1px 6px",
        borderRadius: 9999,
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: 0.3,
        textTransform: "none",
        background: open ? OPEN_CHIP.bg : CLOSED_CHIP.bg,
        color: open ? OPEN_CHIP.text : CLOSED_CHIP.text,
      }}
    >
      <ClockIcon
        size={12}
        weight={open ? "fill" : "regular"}
        color={open ? OPEN_CHIP.icon : CLOSED_CHIP.icon}
      />
      {open
        ? minutesUntilClose != null
          ? moreHoursLabel(minutesUntilClose)
          : ""
        : "Closed"}
    </span>
  );
}

// Mirrors OpenChip for wifi: the wifi icon alone reads as "has wifi", so we show
// just the remaining-time text. A slashed icon covers the off state, labelled
// "never" for the `never` policy and "no wifi" when a window has merely closed
// for the day. Only rendered for cafes whose wifi differs from open hours;
// "full" cafes have wifi for all open hours (the open pill already implies it)
// and unknown cafes render no chip at all.
function WifiChip({
  on,
  minutesUntilOff,
  never,
}: {
  on: boolean;
  minutesUntilOff: number | null;
  never: boolean;
}) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "1px 6px",
        borderRadius: 9999,
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: 0.3,
        textTransform: "none",
        background: on ? WIFI_CHIP.bg : WIFI_OFF_CHIP.bg,
        color: on ? WIFI_CHIP.text : WIFI_OFF_CHIP.text,
      }}
    >
      {on ? (
        <WifiHighIcon size={12} weight="bold" color={WIFI_CHIP.icon} />
      ) : (
        <WifiSlashIcon size={12} weight="regular" color={WIFI_OFF_CHIP.icon} />
      )}
      {on
        ? minutesUntilOff != null
          ? moreHoursLabel(minutesUntilOff)
          : ""
        : never
          ? "never"
          : "no wifi"}
    </span>
  );
}

/**
 * Wifi state at the current time for a cafe with an explicit policy. Returns
 * null for cafes that should show no wifi chip (closed now, wifi unknown, or
 * "full" wifi matching open hours — the open pill already conveys that).
 */
function wifiChipState(
  cafe: Cafe,
  now: TimePoint,
  open: boolean,
): { on: boolean; minutesUntilOff: number | null; never: boolean } | null {
  if (!open || cafe.wifi.kind === "unknown" || cafe.wifi.kind === "full")
    return null;
  const resolved = resolveWifiHours(cafe.hours, cafe.wifi);
  const today = resolved ? parseDailyHours(resolved[now.day]) : null;
  const on = !!today && now.minutes >= today.open && now.minutes <= today.close;
  return {
    on,
    minutesUntilOff: on ? today!.close - now.minutes : null,
    never: cafe.wifi.kind === "never",
  };
}

/**
 * The guide popup's body: open/wifi state at the scrubber's selected time, then
 * the week's hours, then any note. Read from `now` rather than the wall clock so
 * the popup tracks the dial exactly, like the pins do.
 */
export function GuidePopupBody({ cafe, now }: { cafe: Cafe; now: TimePoint }) {
  const interval = intervalForDay(cafe.hours, now.day);
  const open = isOpenAt(interval, now.minutes);
  const minutesUntilClose =
    open && interval ? interval.close - now.minutes : null;
  const wifi = wifiChipState(cafe, now, open);

  return (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <OpenChip open={open} minutesUntilClose={minutesUntilClose} />
        {wifi ? (
          <WifiChip
            on={wifi.on}
            minutesUntilOff={wifi.minutesUntilOff}
            never={wifi.never}
          />
        ) : null}
      </div>
      {/* The shell's own gap handles the rest; this pair of margins is the
          extra air the hours grid wants on either side of it. */}
      <div style={{ margin: "12px 0" }}>
        <HoursMini hours={cafe.hours} />
      </div>
      {cafe.notes ? (
        <div style={{ fontSize: 12, color: MUTED_TEXT }}>{cafe.notes}</div>
      ) : null}
    </>
  );
}
