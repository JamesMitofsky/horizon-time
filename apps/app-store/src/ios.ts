/**
 * The apps' screens, drawn in points as SwiftUI lays them out, from the
 * metrics in the Swift: `DayTimeline` (gutter 6 + 58 + 6, an hour 60 points
 * tall, footnote over caption2 in the gutter, a 3-point bar and an 18% fill
 * for each event), `CalendarBar` (a bold large title, a glass capsule, the
 * day's daylight beneath), `WeekPager` (a 46-point header of day numbers),
 * the widgets (`HorizonTimeWidget`, `HorizonWaveWidget`) and the watch face
 * (`FaceView`). SF Pro is stood in for by Inter, New York by Source Serif.
 */
import {
  ABBREVIATION,
  HOUR,
  MINUTE,
  addDays,
  clock,
  cycleOn,
  dateParts,
  eventSubtitle,
  eventsOn,
  gutterLines,
  midday,
  midnight,
  placeEvents,
  readingsAt,
  shownLines,
  sunPhase,
  zones,
  type CalendarEvent,
  type Phase,
} from "./model.ts";
import type { CalendarDate } from "@horizon-time/core";
import { inkOver, skyFor, skyHTML } from "./sky.ts";

export type Appearance = "light" | "dark";

/** `DayTimeline.tint`. */
export const TINT: Record<Appearance, Record<Phase, string>> = {
  light: {
    day: "#FFFFFF",
    goldenHour: "#FFEED2",
    twilight: "#FBD8D4",
    night: "#C7D1E9",
  },
  dark: {
    day: "#0B111F",
    goldenHour: "#3B260D",
    twilight: "#523431",
    night: "#454E58",
  },
};

const SYSTEM = {
  light: {
    background: "#FFFFFF",
    label: "#000000",
    secondary: "rgba(60,60,67,.6)",
    tertiary: "rgba(60,60,67,.3)",
    orange: "#FF9500",
    red: "#FF3B30",
    glass: "rgba(255,255,255,.72)",
    glassEdge: "rgba(0,0,0,.06)",
  },
  dark: {
    background: "#000000",
    label: "#FFFFFF",
    secondary: "rgba(235,235,245,.6)",
    tertiary: "rgba(235,235,245,.3)",
    orange: "#FF9F0A",
    red: "#FF453A",
    glass: "rgba(58,58,62,.72)",
    glassEdge: "rgba(255,255,255,.08)",
  },
};

/* ── Symbols ────────────────────────────────────────────────────────────── */

const sunMax = (size: number, color: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" style="vertical-align:-0.16em"><circle cx="12" cy="12" r="4.2"/>${[
    0, 45, 90, 135, 180, 225, 270, 315,
  ]
    .map((a) => {
      const r = (a * Math.PI) / 180;
      return `<line x1="${12 + Math.cos(r) * 7.4}" y1="${12 + Math.sin(r) * 7.4}" x2="${12 + Math.cos(r) * 10}" y2="${12 + Math.sin(r) * 10}"/>`;
    })
    .join("")}</svg>`;

const ellipsis = (color: string) =>
  `<svg width="22" height="6" viewBox="0 0 22 6" fill="${color}"><circle cx="3" cy="3" r="2.4"/><circle cx="11" cy="3" r="2.4"/><circle cx="19" cy="3" r="2.4"/></svg>`;

export const sunsetSymbol = (size: number, color: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}" style="vertical-align:-0.12em"><path d="M12 9.5a5.5 5.5 0 0 1 5.5 5.5h-11A5.5 5.5 0 0 1 12 9.5Z"/><rect x="2" y="16.6" width="20" height="1.8" rx=".9"/><path d="M12 8.4 15 4.9h-2.1V2.5h-1.8v2.4H9Z"/></svg>`;

export const sunriseSymbol = (size: number, color: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}" style="vertical-align:-0.12em"><path d="M12 9.5a5.5 5.5 0 0 1 5.5 5.5h-11A5.5 5.5 0 0 1 12 9.5Z"/><rect x="2" y="16.6" width="20" height="1.8" rx=".9"/><path d="M12 2.5 15 6h-2.1v2.4h-1.8V6H9Z"/></svg>`;

/* ── Chrome ─────────────────────────────────────────────────────────────── */

/** The status bar of an iPhone with a Dynamic Island, showing `time`. */
export function statusBar(time: string, color: string, width = 440) {
  return `<div style="position:absolute;left:0;top:0;width:${width}px;height:62px;color:${color};z-index:5">
    <div style="position:absolute;left:${width / 2 - 63}px;top:11px;width:126px;height:37px;border-radius:19px;background:#000"></div>
    <div style="position:absolute;left:0;width:${width / 2 - 63}px;top:19px;text-align:center;font:600 17px/22px var(--sf);letter-spacing:-.2px;font-feature-settings:'tnum'">${time}</div>
    <div style="position:absolute;right:0;width:${width / 2 - 63}px;top:22px;display:flex;justify-content:center;gap:7px;align-items:center">
      <svg width="19" height="12" viewBox="0 0 19 12" fill="${color}"><rect x="0" y="8" width="3.2" height="4" rx="1"/><rect x="5" y="5.5" width="3.2" height="6.5" rx="1"/><rect x="10" y="3" width="3.2" height="9" rx="1"/><rect x="15" y="0" width="3.2" height="12" rx="1"/></svg>
      <svg width="17" height="12" viewBox="0 0 17 12" fill="${color}"><path d="M8.5 2.6c2.4 0 4.6.9 6.3 2.5l1.3-1.3A10.6 10.6 0 0 0 8.5.8 10.6 10.6 0 0 0 .9 3.8l1.3 1.3A8.8 8.8 0 0 1 8.5 2.6Zm0 3.6c1.4 0 2.7.5 3.7 1.4l1.3-1.3a7.1 7.1 0 0 0-10 0l1.3 1.3a5.4 5.4 0 0 1 3.7-1.4Zm0 3.5c.5 0 .9.2 1.2.5L8.5 11.4 7.3 10.2c.3-.3.7-.5 1.2-.5Z"/></svg>
      <svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.8" fill="none" stroke="${color}" stroke-opacity=".35"/><rect x="2" y="2" width="17" height="9" rx="2.5" fill="${color}"/><path d="M25 4.4v4.2c.8-.3 1.4-1.1 1.4-2.1S25.8 4.7 25 4.4Z" fill="${color}" fill-opacity=".4"/></svg>
    </div>
  </div>`;
}

/** An iPad's status bar: the time and date at the leading edge, no island. */
export function tabletStatusBar(
  time: string,
  date: string,
  color: string,
  width: number,
) {
  return `<div style="position:absolute;left:0;top:0;width:${width}px;height:24px;color:${color};z-index:5;display:flex;align-items:center;justify-content:space-between;padding:0 22px;font:600 13px var(--sf);font-feature-settings:'tnum'">
    <span>${time}&nbsp;&nbsp;<span style="font-weight:500">${date}</span></span>
    <span style="display:flex;gap:6px;align-items:center">
      <svg width="16" height="11" viewBox="0 0 17 12" fill="${color}"><path d="M8.5 2.6c2.4 0 4.6.9 6.3 2.5l1.3-1.3A10.6 10.6 0 0 0 8.5.8 10.6 10.6 0 0 0 .9 3.8l1.3 1.3A8.8 8.8 0 0 1 8.5 2.6Zm0 3.6c1.4 0 2.7.5 3.7 1.4l1.3-1.3a7.1 7.1 0 0 0-10 0l1.3 1.3a5.4 5.4 0 0 1 3.7-1.4Zm0 3.5c.5 0 .9.2 1.2.5L8.5 11.4 7.3 10.2c.3-.3.7-.5 1.2-.5Z"/></svg>
      <span style="font-weight:500">86%</span>
      <svg width="25" height="12" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.8" fill="none" stroke="${color}" stroke-opacity=".35"/><rect x="2" y="2" width="17" height="9" rx="2.5" fill="${color}"/></svg>
    </span>
  </div>`;
}

export const homeIndicator = (color: string, width = 440, height = 956) =>
  `<div style="position:absolute;left:${width / 2 - 72}px;top:${height - 13}px;width:144px;height:5px;border-radius:3px;background:${color};z-index:5"></div>`;

/** `CalendarBar`: the name of what's in view, its daylight beneath, and
    Today and the menu in a glass capsule. */
function calendarBar(
  heading: string,
  summary: string,
  showToday: boolean,
  look: Appearance,
  width: number,
  inset = 62,
) {
  const s = SYSTEM[look];
  return `<div style="position:absolute;left:0;top:0;width:${width}px;padding:${inset + 12}px ${inset === 62 ? 16 : 24}px 8px;box-sizing:border-box;background:${s.background};z-index:4">
    <div style="display:flex;align-items:center;gap:12px">
      <div style="flex:1;font:700 34px/41px var(--sf);letter-spacing:.2px;color:${s.label};white-space:nowrap">${heading}</div>
      <div style="display:flex;align-items:center;height:44px;border-radius:22px;background:${s.glass};box-shadow:0 0 0 .5px ${s.glassEdge},0 4px 14px rgba(0,0,0,.08), inset 0 1px 0 rgba(255,255,255,${look === "light" ? 0.9 : 0.12});font:500 17px var(--sf);color:${s.label}">
        ${showToday ? `<span style="padding:0 4px 0 16px">Today</span>` : ""}
        <span style="width:44px;height:44px;display:flex;align-items:center;justify-content:center">${ellipsis(s.label)}</span>
      </div>
    </div>
    <div style="margin-top:3px;font:400 15px/20px var(--sf);color:${s.secondary};white-space:nowrap">${summary}</div>
  </div>`;
}

const BAR = 12 + 44 + 3 + 20 + 8;
export const BAR_HEIGHT = 62 + BAR;

/* ── A timeline column ──────────────────────────────────────────────────── */

interface ColumnOptions {
  date: CalendarDate;
  /** The instant at the top of the visible timeline. */
  top: number;
  /** The visible timeline's own top, in the screen. */
  y0: number;
  height: number;
  hourHeight: number;
  left: number;
  width: number;
  /** Where events and rules start, past the gutter. */
  leading: number;
  look: Appearance;
  now?: number;
  compact?: boolean;
  events: CalendarEvent[];
}

function column(o: ColumnOptions) {
  const s = SYSTEM[o.look];
  const y = (t: number) => o.y0 + ((t - o.top) / HOUR) * o.hourHeight;
  const end = o.top + (o.height / o.hourHeight) * HOUR;
  const parts: string[] = [];
  const box = (top: number, h: number, css: string) =>
    `<div style="position:absolute;left:${o.left}px;top:${top}px;width:${o.width}px;height:${h}px;${css}"></div>`;

  for (const zone of zones(o.top - HOUR, end + HOUR)) {
    const a = Math.max(o.y0, y(zone.start));
    const b = Math.min(o.y0 + o.height, y(zone.end));
    if (b > a)
      parts.push(box(a, b - a, `background:${TINT[o.look][zone.phase]}`));
  }

  const lines = shownLines(gutterLines(o.date, o.top - HOUR, end + HOUR), (t) =>
    y(t),
  );
  for (const line of lines) {
    const ly = y(line.instant);
    if (ly < o.y0 - 20 || ly > o.y0 + o.height + 20) continue;
    const h = line.crossing ? 1 : 0.5;
    parts.push(
      `<div style="position:absolute;left:${o.left + o.leading}px;top:${ly - h / 2}px;width:${o.width - o.leading}px;height:${h}px;background:${line.crossing ? "rgba(255,149,0,.6)" : o.look === "light" ? "rgba(60,60,67,.15)" : "rgba(235,235,245,.15)"}"></div>`,
    );
  }

  // Midday and the night's switch, dotted.
  const cycles = [-1, 0, 1].map((d) => cycleOn(addDays(o.date, d)));
  for (const t of cycles.flatMap((c) => [+midday(c), +midnight(c)])) {
    const ly = y(t);
    if (ly < o.y0 || ly > o.y0 + o.height) continue;
    parts.push(
      `<div style="position:absolute;left:${o.left + o.leading}px;top:${ly - 0.5}px;width:${o.width - o.leading}px;height:1px;background-image:linear-gradient(90deg, ${o.look === "light" ? "rgba(60,60,67,.24)" : "rgba(235,235,245,.24)"} 2px, transparent 2px);background-size:5px 1px"></div>`,
    );
  }

  const inset = o.compact ? 1 : 4;
  const width = o.width - o.leading - 2 * inset;
  const placed = placeEvents(o.events);
  for (const ev of o.events) {
    const p = placed.get(ev)!;
    const colWidth = width / p.columns;
    const top = y(ev.start);
    const bottom = Math.max(y(ev.end), top + (20 / 60) * o.hourHeight);
    const h = bottom - top - 2;
    if (bottom < o.y0 || top > o.y0 + o.height) continue;
    const titleLines = o.compact
      ? Math.max(1, Math.floor((h - 4) / 13))
      : h < 40
        ? 1
        : 2;
    parts.push(`<div style="position:absolute;left:${o.left + o.leading + inset + p.column * colWidth}px;top:${top + 1}px;width:${colWidth - 2}px;height:${h}px;border-radius:${o.compact ? 3 : 5}px;overflow:hidden;display:flex;background:color-mix(in srgb, ${ev.color} 18%, transparent)">
      <div style="width:${o.compact ? 2 : 3}px;flex:none;background:${ev.color}"></div>
      <div style="padding:${o.compact ? "2px 2px" : "3px 5px"};min-width:0">
        <div style="font:600 ${o.compact ? 11 : 12}px/${o.compact ? 13 : 16}px var(--sf);color:${s.label};display:-webkit-box;-webkit-line-clamp:${titleLines};-webkit-box-orient:vertical;overflow:hidden;${o.compact ? "word-break:break-word;letter-spacing:-.1px" : ""}">${ev.title}</div>
        ${!o.compact && h >= 40 ? `<div style="font:400 11px/13px var(--sf);font-feature-settings:'tnum';color:${s.secondary};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px">${eventSubtitle(ev.start)}</div>` : ""}
      </div>
    </div>`);
  }

  if (o.now !== undefined) {
    const ly = y(o.now);
    if (ly >= o.y0 && ly <= o.y0 + o.height)
      parts.push(`<div style="position:absolute;left:${o.left + o.leading}px;top:${ly - 0.75}px;width:${o.width - o.leading}px;height:1.5px;background:${s.red};z-index:2">
        <div style="position:absolute;left:-4px;top:-3.25px;width:8px;height:8px;border-radius:50%;background:${s.red}"></div></div>`);
  }
  return { html: parts.join(""), lines, y };
}

/** `GutterLabel`s down a gutter. */
function gutter(
  lines: ReturnType<typeof column>["lines"],
  y: (t: number) => number,
  o: {
    y0: number;
    height: number;
    look: Appearance;
    left?: number;
    width?: number;
  },
) {
  const s = SYSTEM[o.look];
  const left = (o.left ?? 0) + 6;
  return lines
    .filter(
      (l) => y(l.instant) > o.y0 + 4 && y(l.instant) < o.y0 + o.height - 4,
    )
    .map(
      (
        l,
      ) => `<div style="position:absolute;left:${left}px;top:${y(l.instant) - 16}px;width:${o.width ?? 58}px;height:32px;display:flex;flex-direction:column;align-items:flex-end;justify-content:center;font-feature-settings:'tnum';white-space:nowrap;z-index:1">
      <div style="font:500 13px/16px var(--sf);color:${s.secondary};letter-spacing:-.1px">${l.primary}${l.label ? ` ${ABBREVIATION[l.label]}` : ""}</div>
      <div style="font:400 11px/13px var(--sf);color:${s.tertiary}">${l.secondary}</div>
    </div>`,
    )
    .join("");
}

/* ── Screens ────────────────────────────────────────────────────────────── */

export interface ScreenOptions {
  now: number;
  look?: Appearance;
  width?: number;
  height?: number;
  hourHeight?: number;
  /** The instant at the top of the visible timeline. Defaults to two hours
      before now. */
  top?: number;
  date?: CalendarDate;
  showToday?: boolean;
  /** An iPad's screen: its status bar, and its bar beneath it. */
  tablet?: boolean;
}

const chrome = (o: ScreenOptions, look: Appearance, width: number) => {
  const s = SYSTEM[look];
  const p = dateParts(new Date(o.now));
  return {
    top: o.tablet ? 24 : 62,
    status: o.tablet
      ? tabletStatusBar(
          clock(new Date(o.now)),
          `${p.weekday.slice(0, 3)} ${p.day} ${p.month.slice(0, 3)}`,
          s.label,
          width,
        )
      : statusBar(clock(new Date(o.now)), s.label, width),
  };
};

const durationHM = (ms: number) => {
  const minutes = Math.round(ms / MINUTE);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

/** The day view: `DayScreen` with its bar, gutter and timeline. */
export function dayScreen(o: ScreenOptions & { date: CalendarDate }) {
  const look = o.look ?? "light";
  const s = SYSTEM[look];
  const width = o.width ?? 440;
  const height = o.height ?? 956;
  const hourHeight = o.hourHeight ?? 60;
  const c = cycleOn(o.date);
  const top = o.top ?? o.now - 2 * HOUR;
  const p = dateParts(new Date(+c.sunrise + 4 * HOUR));
  const ch = chrome(o, look, width);
  const y0 = ch.top + BAR;
  const col = column({
    date: o.date,
    top,
    y0,
    height: height - y0,
    hourHeight,
    left: 0,
    width,
    leading: 70,
    look,
    now: o.now,
    events: eventsOn(o.date, weekdayIndex(o.date)),
  });
  return `<div class="screen" style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:${TINT[look].day}">
    ${col.html}
    ${gutter(col.lines, col.y, { y0, height: height - y0, look })}
    ${calendarBar(`${p.month} ${p.day}`, `${sunMax(15, s.secondary)} ${durationHM(+c.sunset - +c.sunrise)}`, o.showToday ?? false, look, width, ch.top)}
    ${ch.status}
    ${homeIndicator(s.label, width, height)}
  </div>`;
}

/** Monday first, as an en-GB calendar has it. */
export const weekdayIndex = (date: CalendarDate) =>
  (new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay() + 6) % 7;

/** The week view: `WeekPager`'s page of seven columns beside one gutter. */
export function weekScreen(o: ScreenOptions & { date: CalendarDate }) {
  const look = o.look ?? "light";
  const s = SYSTEM[look];
  const width = o.width ?? 440;
  const height = o.height ?? 956;
  const hourHeight = o.hourHeight ?? 46;
  const first = addDays(o.date, -weekdayIndex(o.date));
  const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const top = o.top ?? o.now - 3 * HOUR;
  const header = 46;
  const ch = chrome(o, look, width);
  const y0 = ch.top + BAR + header;
  const gutterWidth = 70;
  const colWidth = (width - gutterWidth) / 7;
  const columns = days.map((date, i) => {
    // Each day's own frame, a day on from the one before, so a time of day
    // sits at the same height in every column.
    const dayTop = top + (i - weekdayIndex(o.date)) * 86_400_000;
    return column({
      date,
      top: dayTop,
      y0,
      height: height - y0,
      hourHeight,
      left: gutterWidth + i * colWidth,
      width: colWidth,
      leading: 0,
      look,
      now: date.day === o.date.day ? o.now : undefined,
      compact: true,
      events: eventsOn(date, i),
    });
  });
  const today = columns[weekdayIndex(o.date)];
  // The gutter reads today's column, with the shading run under it.
  const gutterShade = column({
    date: o.date,
    top,
    y0,
    height: height - y0,
    hourHeight,
    left: 0,
    width: gutterWidth,
    leading: gutterWidth,
    look,
    events: [],
  });
  const firstP = dateParts(
    new Date(Date.UTC(first.year, first.month - 1, first.day, 12)),
  );
  const last = days[6];
  const lastP = dateParts(
    new Date(Date.UTC(last.year, last.month - 1, last.day, 12)),
  );
  const heading =
    firstP.month === lastP.month
      ? `${firstP.month} ${firstP.year}`
      : `${firstP.month.slice(0, 3)} – ${lastP.month.slice(0, 3)} ${lastP.year}`;
  const daylight = (d: CalendarDate) => {
    const c = cycleOn(d);
    return Math.round((+c.sunset - +c.sunrise) / MINUTE);
  };
  const change = daylight(last) - daylight(first);
  const headerHTML = `<div style="position:absolute;left:0;top:${ch.top + BAR}px;width:${width}px;height:${header}px;background:${s.background};box-shadow:0 .5px 0 ${look === "light" ? "rgba(60,60,67,.3)" : "rgba(235,235,245,.3)"};z-index:3;display:flex">
    <div style="width:${gutterWidth}px"></div>
    ${days
      .map((d) => {
        const isToday = d.day === o.date.day;
        return `<div style="width:${colWidth}px;display:flex;align-items:center;justify-content:center"><div style="min-width:34px;height:34px;border-radius:17px;display:flex;align-items:center;justify-content:center;font:${isToday ? 700 : 500} 20px var(--sf);font-feature-settings:'tnum';color:${isToday ? "#fff" : s.label};background:${isToday ? s.red : "transparent"}">${d.day}</div></div>`;
      })
      .join("")}
  </div>`;
  return `<div class="screen" style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:${TINT[look].day}">
    ${gutterShade.html}
    ${columns.map((c) => c.html).join("")}
    ${days
      .slice(1)
      .map(
        (_, i) =>
          `<div style="position:absolute;left:${gutterWidth + (i + 1) * colWidth}px;top:${y0}px;width:.5px;height:${height - y0}px;background:${look === "light" ? "rgba(60,60,67,.12)" : "rgba(235,235,245,.12)"};z-index:1"></div>`,
      )
      .join("")}
    ${gutter(today.lines, today.y, { y0, height: height - y0, look })}
    ${headerHTML}
    ${calendarBar(heading, `${sunMax(15, s.secondary)} ${change < 0 ? "−" : change > 0 ? "+" : "±"}${Math.abs(change)}m`, false, look, width, ch.top)}
    ${ch.status}
    ${homeIndicator(s.label, width, height)}
  </div>`;
}

/* ── Widgets ────────────────────────────────────────────────────────────── */

const SERIF = "var(--ny)";

export type WidgetFamily = "small" | "medium" | "large";
export const WIDGET_SIZE: Record<WidgetFamily, [number, number]> = {
  small: [170, 170],
  medium: [364, 170],
  large: [364, 382],
};

/** `SkyReading`: the reading over its sky, in the bottom corner, its
    flipside beneath. */
export function skyWidget(
  family: WidgetFamily,
  now: number,
  opts: { drift?: number; twinkle?: number } = {},
) {
  const [w, h] = WIDGET_SIZE[family];
  const area =
    family === "small"
      ? { y: 0.3, height: 0.7 }
      : family === "medium"
        ? { y: 0.35, height: 0.65 }
        : { y: 0.6, height: 0.4 };
  const sky = skyFor(new Date(now), { x: 0.3, y: area.y + area.height / 2 });
  const ink = inkOver(sky);
  const { reading, flipside } = readingsAt(new Date(now));
  const size = family === "large" ? 60 : 44;
  const body =
    family === "small"
      ? `<div style="font:600 ${size}px/1.05 ${SERIF};color:${ink.primary}">${reading.display}</div>
         <div style="font:600 ${size / 2}px/1.1 ${SERIF};color:${ink.label}">${reading.label}</div>`
      : `<div style="font:600 ${size}px/1.05 ${SERIF};white-space:nowrap"><span style="color:${ink.primary}">${reading.display}</span> <span style="color:${ink.label}">${reading.label}</span></div>`;
  return `<div style="position:relative;width:${w}px;height:${h}px;border-radius:24px;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.12), 0 10px 40px rgba(0,0,0,.18)">
    ${skyHTML(sky, { width: w, height: h, grain: 0.5, ...opts })}
    <div data-fit style="position:absolute;left:16px;right:16px;bottom:16px;font-feature-settings:'tnum';letter-spacing:-.01em">
      ${body}
      <div style="font:600 ${size * 0.4}px/1.15 ${SERIF};color:${ink.label};margin-top:2px;white-space:nowrap">${flipside.text}</div>
    </div>
  </div>`;
}

/** `HorizonWaveWidget`: one cycle of a sine through the horizon, the
    crossing the reading names in the middle, a dot for now. */
export function waveDrawing(
  now: number,
  w: number,
  h: number,
  look: "full" | "tinted" = "full",
  stroke = 2,
) {
  const phase = sunPhase(new Date(now));
  const startCrossing = phase.isDaytime ? "sunrise" : "sunset";
  const endCrossing = phase.isDaytime ? "sunset" : "sunrise";
  let crossing: string;
  let x: number;
  if (phase.progress <= 0.5) {
    crossing = startCrossing;
    x = 0.5 + phase.progress / 2;
  } else {
    crossing = endCrossing;
    x = 0.5 - (1 - phase.progress) / 2;
  }
  const amp = 0.28;
  const pt = (u: number) => [
    u * w,
    h *
      (0.5 -
        amp * Math.sin(2 * Math.PI * u) * (crossing === "sunset" ? 1 : -1)),
  ];
  const d = Array.from({ length: 121 }, (_, i) => pt(i / 120))
    .map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(2)} ${b.toFixed(2)}`)
    .join("");
  const colors =
    look === "full"
      ? {
          line: "rgb(199,199,199)",
          horizon: "rgb(230,230,230)",
          dot: "rgb(61,140,143)",
        }
      : {
          line: "rgba(255,255,255,.5)",
          horizon: "rgba(255,255,255,.8)",
          dot: "#fff",
        };
  const [hx, hy] = pt(0.5);
  const [dx, dy] = pt(x);
  const dot = stroke * 5;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;overflow:visible">
    <path d="${d}" fill="none" stroke="${colors.line}" stroke-width="${stroke}" stroke-linecap="round"/>
    <rect x="${hx - stroke * 4}" y="${hy - 0.75}" width="${stroke * 8}" height="1.5" rx=".75" fill="${colors.horizon}"/>
    <circle cx="${dx}" cy="${dy}" r="${dot / 2}" fill="${colors.dot}" style="filter:drop-shadow(0 0 3px ${colors.dot})"/>
  </svg>`;
}

/** The Lock Screen: the clock over a wallpaper of the sky, the inline
    reading above it, the reading and the wave beneath. */
export function lockScreen(
  now: number,
  opts: {
    width?: number;
    height?: number;
    drift?: number;
    twinkle?: number;
  } = {},
) {
  const width = opts.width ?? 440;
  const height = opts.height ?? 956;
  const sky = skyFor(new Date(now), { x: 0.5, y: 0.25 });
  const { reading, flipside } = readingsAt(new Date(now));
  const p = dateParts(new Date(now));
  const phase = sunPhase(new Date(now));
  const glass = "rgba(255,255,255,.92)";
  // `CircularReading`: a capacity gauge filling through the day or night,
  // the count and its label inside.
  const ring = (() => {
    const r = 29;
    const c = 2 * Math.PI * r;
    return `<div style="width:72px;height:72px;border-radius:50%;background:rgba(255,255,255,.14);backdrop-filter:blur(14px);display:flex;align-items:center;justify-content:center;position:relative">
      <svg width="72" height="72" viewBox="0 0 72 72" style="position:absolute;inset:0;transform:rotate(-90deg)"><circle cx="36" cy="36" r="${r}" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="5"/><circle cx="36" cy="36" r="${r}" fill="none" stroke="${glass}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c * phase.progress} ${c}"/></svg>
      <div style="text-align:center;color:${glass};font:600 17px/1 ${SERIF};font-feature-settings:'tnum'">${reading.display}<div style="font:600 9px/1.3 var(--sf)">${reading.label}</div></div>
    </div>`;
  })();
  const symbol = reading.label.endsWith("rise") ? sunriseSymbol : sunsetSymbol;
  return `<div class="screen" style="position:relative;width:${width}px;height:${height}px;overflow:hidden">
    ${skyHTML(sky, { width, height, grain: 1 / 3, drift: opts.drift, twinkle: opts.twinkle })}
    <div style="position:absolute;inset:0;background:linear-gradient(180deg, rgba(0,0,0,.12), transparent 40%)"></div>
    ${statusBar("", "#fff", width)}
    <div style="position:absolute;left:0;right:0;top:${height * 0.0905}px;text-align:center;color:${glass};font:600 19px/24px var(--sf);text-shadow:0 1px 10px rgba(0,0,0,.12)">${p.weekday} ${p.day} ${p.month.slice(0, 3)}&nbsp;&nbsp;${symbol(17, glass)} ${reading.text}</div>
    <div style="position:absolute;left:0;right:0;top:${height * 0.112}px;text-align:center;color:${glass};font:700 112px/1 var(--sfr);letter-spacing:-2px;font-feature-settings:'tnum';text-shadow:0 2px 20px rgba(0,0,0,.1)">${clock(new Date(now))}</div>
    <div style="position:absolute;left:0;right:0;top:${height * 0.262}px;display:flex;justify-content:center;gap:14px;align-items:center">
      ${ring}
      <div style="width:158px;height:72px;border-radius:18px;display:flex;flex-direction:column;justify-content:center;color:${glass};font-feature-settings:'tnum';white-space:nowrap">
        <div style="font:600 26px/1.1 ${SERIF}">${reading.display} <span style="font-size:13px;opacity:.7">${reading.label}</span></div>
        <div style="font:600 13px/1.3 ${SERIF};opacity:.7;margin-top:2px">${flipside.text}</div>
      </div>
    </div>
    <div style="position:absolute;left:46px;top:${height - 110}px;width:50px;height:50px;border-radius:25px;background:rgba(0,0,0,.22);backdrop-filter:blur(10px)"></div>
    <div style="position:absolute;right:46px;top:${height - 110}px;width:50px;height:50px;border-radius:25px;background:rgba(0,0,0,.22);backdrop-filter:blur(10px)"></div>
    ${homeIndicator("#fff", width, height)}
  </div>`;
}

/** StandBy, landscape: the reading alone, label beside the digits, and the
    wave, both on black. */
export function standBy(
  now: number,
  opts: { width?: number; height?: number } = {},
) {
  const width = opts.width ?? 956;
  const height = opts.height ?? 440;
  const { reading, flipside } = readingsAt(new Date(now));
  const tile = (height - 64) | 0;
  return `<div class="screen" style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#000;display:flex;align-items:center;justify-content:center;gap:24px">
    <div style="width:${tile}px;height:${tile}px;border-radius:44px;background:#1c1c1e;position:relative;overflow:hidden">
      <div style="position:absolute;left:30px;bottom:34px;font-feature-settings:'tnum';color:#fff;white-space:nowrap">
        <div style="font:600 52px/1.05 ${SERIF}">${reading.display} <span style="font-size:26px;color:rgba(235,235,245,.6)">${reading.label}</span></div>
        <div style="font:600 26px/1.3 ${SERIF};color:rgba(235,235,245,.6)">${flipside.text}</div>
      </div>
    </div>
    <div style="width:${tile}px;height:${tile}px;border-radius:44px;background:#000;box-shadow:inset 0 0 0 1px #1c1c1e;overflow:hidden">
      ${waveDrawing(now, tile, tile, "full", 4)}
    </div>
  </div>`;
}

/* ── Apple Watch ────────────────────────────────────────────────────────── */

/** `Face`: the reading over the sky with the ring round the screen's edge,
    in points of a 422×514-pixel display at 2x. */
export function watchFace(
  now: number,
  opts: {
    width?: number;
    height?: number;
    radius?: number;
    drift?: number;
    twinkle?: number;
    dimmed?: boolean;
  } = {},
) {
  const width = opts.width ?? 211;
  const height = opts.height ?? 257;
  const radius = opts.radius ?? 55;
  const sky = skyFor(new Date(now), { x: 0.5, y: 0.51 });
  const ink = opts.dimmed
    ? { primary: "rgb(217,217,217)", label: "rgb(140,140,140)" }
    : inkOver(sky);
  const { reading, flipside } = readingsAt(new Date(now));
  const phase = sunPhase(new Date(now));
  const line = Math.max(width * 0.03, 4);
  const inset = line / 2 + 1;
  const rw = width - 2 * inset;
  const rh = height - 2 * inset;
  const rr = radius - inset;
  // A rounded rectangle traced from six o'clock, clockwise as a ring fills.
  const perimeter = 2 * (rw - 2 * rr) + 2 * (rh - 2 * rr) + 2 * Math.PI * rr;
  const path = `M${width / 2} ${height - inset} H${inset + rr} A${rr} ${rr} 0 0 1 ${inset} ${height - inset - rr} V${inset + rr} A${rr} ${rr} 0 0 1 ${inset + rr} ${inset} H${width - inset - rr} A${rr} ${rr} 0 0 1 ${width - inset} ${inset + rr} V${height - inset - rr} A${rr} ${rr} 0 0 1 ${width - inset - rr} ${height - inset} Z`;
  const ringColor = opts.dimmed
    ? "rgb(115,115,115)"
    : phase.isDaytime
      ? "rgba(13,13,13,.85)"
      : "rgba(255,255,255,.9)";
  return `<div style="position:relative;width:${width}px;height:${height}px;overflow:hidden;background:#000">
    ${opts.dimmed ? "" : skyHTML(sky, { width, height, grain: 0.5, drift: opts.drift, twinkle: opts.twinkle })}
    <svg width="${width}" height="${height}" style="position:absolute;inset:0"><path d="${path}" fill="none" stroke="${ringColor}" stroke-width="${line}" stroke-dasharray="${perimeter * phase.progress} ${perimeter}"/></svg>
    <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-feature-settings:'tnum';white-space:nowrap">
      <div style="font:600 ${width * 0.29}px/1.1 ${SERIF};color:${ink.primary};letter-spacing:-.01em">${reading.display}</div>
      <div style="font:600 ${width * 0.11}px/1.15 ${SERIF};color:${ink.label}">${reading.label}</div>
      <div style="font:600 ${width * 0.075}px/1.2 ${SERIF};color:${ink.label};margin-top:${width * 0.05}px">${flipside.text}</div>
    </div>
  </div>`;
}
