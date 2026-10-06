/** @jsxImportSource react */
// Lifted from the coffee tracker
// (packages/ui/src/components/cafe-map/HoursMini.tsx), and still React — this
// directory holds other projects' code as it shipped, and translating it would
// have made the exhibit a claim about the original rather than the original.
//
// Two edits. The exported `WIFI_MINI_COLORS` preset is gone: it recolors this
// chart for wifi windows in the details sheet, and no details sheet came over.
// And the two colors the source read as CSS custom properties are imported from
// ./map-palette instead — see that file for why the vars could not come along.
import { Fragment } from "react";
import {
  formatMinutes,
  groupHoursByRun,
  weekDomain,
  type CafeHours,
} from "./hours";
import {
  HOURS_BAR as HOURS_MINI_BAR,
  HOURS_TRACK as HOURS_MINI_TRACK,
  INK as HOURS_MINI_LABEL,
  MUTED_TEXT as HOURS_MINI_TEXT,
  PAPER,
} from "./map-palette";

/**
 * Compact per-day-run bar chart of a week's windows. Used for open hours in the
 * map popup and reused for wifi hours in the details sheet.
 *
 * Pass `domain` to plot against an external timeline rather than the rows' own
 * min/max — e.g. wifi windows on the open-hours domain, so a wifi window that
 * ends before close reads as a short bar inside the open span.
 */
export function HoursMini({
  hours,
  domain: domainProp,
  closedLabel = "closed",
  emptyLabel = "Closed all week",
  trackColor = HOURS_MINI_TRACK,
  barColor = HOURS_MINI_BAR,
}: {
  hours: CafeHours;
  domain?: { open: number; close: number } | null;
  closedLabel?: string;
  emptyLabel?: string;
  trackColor?: string;
  barColor?: string;
}) {
  const groups = groupHoursByRun(hours);
  const domain = domainProp ?? weekDomain(hours);
  if (!domain) {
    return (
      <div style={{ fontSize: 12, color: HOURS_MINI_TEXT, marginTop: 6 }}>
        {emptyLabel}
      </div>
    );
  }
  const span = domain.close - domain.open;

  return (
    <div
      style={{
        marginTop: 6,
        display: "grid",
        gridTemplateColumns: "auto 1fr",
        columnGap: 8,
        rowGap: 4,
        fontSize: 11,
        color: HOURS_MINI_TEXT,
        alignItems: "center",
      }}
    >
      {groups.map((g) => {
        if (!g.interval) {
          // Closed days show an empty track bar rather than the word inline.
          return (
            <Fragment key={g.rangeLabel}>
              <span style={{ color: HOURS_MINI_LABEL, fontWeight: 500 }}>
                {g.rangeLabel}
              </span>
              <span
                style={{
                  height: 14,
                  background: trackColor,
                  borderRadius: 3,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: HOURS_MINI_TEXT,
                  fontSize: 9,
                  lineHeight: 1,
                }}
              >
                {closedLabel}
              </span>
            </Fragment>
          );
        }
        const leftPct = ((g.interval.open - domain.open) / span) * 100;
        const widthPct = ((g.interval.close - g.interval.open) / span) * 100;
        return (
          <Fragment key={g.rangeLabel}>
            <span style={{ color: HOURS_MINI_LABEL, fontWeight: 500 }}>
              {g.rangeLabel}
            </span>
            <span
              style={{
                position: "relative",
                height: 14,
                background: trackColor,
                borderRadius: 3,
              }}
            >
              <span
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                  background: barColor,
                  borderRadius: 3,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "0 4px",
                  color: PAPER,
                  fontSize: 9,
                  lineHeight: 1,
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                  overflow: "visible",
                }}
              >
                <span>{formatMinutes(g.interval.open)}</span>
                <span>{formatMinutes(g.interval.close)}</span>
              </span>
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
