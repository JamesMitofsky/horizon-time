/**
 * The pieces the artwork is composed from: a device to hold a screen, the
 * type, and the sun's path, which runs on unbroken from one screenshot to
 * the next so that the gallery, swiped through, is one day.
 */
import { getPosition } from "suncalc";
import {
  HOUR,
  MINUTE,
  PLACE,
  clock,
  cycleOn,
  DATE,
  midday,
  readingsAt,
} from "./model.ts";
import { EDGE_REACH, type Sky } from "./sky.ts";

/** Ink for a frame's own type over its sky. */
export function ink(sky: Sky) {
  return sky.scheme === "light"
    ? {
        text: "#141210",
        soft: "rgba(20,18,16,.62)",
        faint: "rgba(20,18,16,.32)",
        hair: "rgba(20,18,16,.22)",
      }
    : {
        text: "#FBF8F3",
        soft: "rgba(251,248,243,.7)",
        faint: "rgba(251,248,243,.38)",
        hair: "rgba(251,248,243,.26)",
      };
}

/* ── Devices ────────────────────────────────────────────────────────────── */

/** A phone with nothing on it but its screen: a slim, dark band round the
    glass, no buttons, no reflections. `screen` is drawn at 440 × 956
    points and scaled to `width`. */
export function phone(
  screen: string,
  width: number,
  opts: { landscape?: boolean; shadow?: boolean } = {},
) {
  const [sw, sh] = opts.landscape ? [956, 440] : [440, 956];
  const scale = width / (sw + 18);
  const bezel = 9 * scale;
  const radius = 64 * scale;
  return `<div style="position:relative;width:${(sw + 18) * scale}px;height:${(sh + 18) * scale}px;border-radius:${radius + bezel}px;background:#0d0d0f;box-shadow:${opts.shadow === false ? "none" : `0 ${40 * scale}px ${90 * scale}px rgba(10,8,20,.28), 0 ${8 * scale}px ${24 * scale}px rgba(10,8,20,.18)`}, inset 0 0 0 ${1.2 * scale}px #3a3a3e">
    <div style="position:absolute;left:${bezel}px;top:${bezel}px;width:${sw * scale}px;height:${sh * scale}px;border-radius:${radius - 4 * scale}px;overflow:hidden;background:#000">
      <div style="width:${sw}px;height:${sh}px;transform:scale(${scale});transform-origin:0 0">${screen}</div>
    </div>
  </div>`;
}

/** An iPad, the same way: a band round a 1032 × 1376-point screen. */
export function tablet(screen: string, width: number) {
  const [sw, sh] = [1032, 1376];
  const scale = width / (sw + 40);
  const bezel = 20 * scale;
  return `<div style="position:relative;width:${(sw + 40) * scale}px;height:${(sh + 40) * scale}px;border-radius:${38 * scale}px;background:#0d0d0f;box-shadow:0 ${40 * scale}px ${100 * scale}px rgba(10,8,20,.25), inset 0 0 0 ${1.5 * scale}px #3a3a3e">
    <div style="position:absolute;left:${bezel}px;top:${bezel}px;width:${sw * scale}px;height:${sh * scale}px;border-radius:${20 * scale}px;overflow:hidden;background:#000">
      <div style="width:${sw}px;height:${sh}px;transform:scale(${scale});transform-origin:0 0">${screen}</div>
    </div>
  </div>`;
}

/* ── The sun's path ─────────────────────────────────────────────────────── */

/** The day the gallery spans: from 07:20, a little before sunrise, round to
    07:20 the next morning, cut into as many equal windows as there are
    screenshots. Each frame's moment must fall in its own window, well
    clear of its edges, so its sun isn't drawn at a seam. */
export const GALLERY_START = Date.UTC(
  DATE.year,
  DATE.month - 1,
  DATE.day,
  5,
  20,
);
export const GALLERY_SPAN = 24 * HOUR;

const ALTITUDE_RANGE = (() => {
  let min = Infinity;
  let max = -Infinity;
  for (
    let t = GALLERY_START;
    t <= GALLERY_START + GALLERY_SPAN;
    t += 10 * MINUTE
  ) {
    const a = getPosition(
      new Date(t),
      PLACE.latitude,
      PLACE.longitude,
    ).altitude;
    min = Math.min(min, a);
    max = Math.max(max, a);
  }
  return { min, max };
})();

export interface PathOptions {
  /** Which window of the day, of `count`, this frame shows. */
  index: number;
  count: number;
  width: number;
  /** Where the curve's top and bottom fall in the frame. */
  top: number;
  height: number;
  /** The moment the sun is drawn at. */
  now: number;
  sky: Sky;
  /** Mark the crossings and midday with their names and times. */
  labels?: boolean;
  /** Bleed past the frame's edges, so the curve meets its neighbours'. */
  frameHeight: number;
  /** The skies of the screenshots either side, which the line's colour
      meets halfway at each seam, as the sky's light does. */
  neighbours?: { left?: Sky; right?: Sky };
}

/** Two CSS colours, `#rrggbb` or `rgba(…)`, mixed. */
function mixColor(a: string, b: string, t: number) {
  const parse = (c: string) =>
    c.startsWith("#")
      ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1)
      : c
          .replace(/[^\d.,]/g, "")
          .split(",")
          .map(Number);
  const [x, y] = [parse(a), parse(b)];
  const m = x.map((v, i) => v + (y[i] - v) * t);
  return `rgba(${m.slice(0, 3).map(Math.round).join(",")},${m[3].toFixed(3)})`;
}

/** Where `sunPath` draws the sun in frame `index` of `count`, in the
    frame's pixels, and how high it stands, in degrees: the place the sky's
    light comes from. */
export function sunPlace(o: {
  index: number;
  count: number;
  width: number;
  top: number;
  height: number;
  now: number;
}) {
  const start = GALLERY_START + (o.index * GALLERY_SPAN) / o.count;
  const end = GALLERY_START + ((o.index + 1) * GALLERY_SPAN) / o.count;
  const altitude = getPosition(
    new Date(o.now),
    PLACE.latitude,
    PLACE.longitude,
  ).altitude;
  return {
    x: ((o.now - start) / (end - start)) * o.width,
    y:
      o.top +
      ((ALTITUDE_RANGE.max - altitude) /
        (ALTITUDE_RANGE.max - ALTITUDE_RANGE.min)) *
        o.height,
    altitude,
  };
}

/** The sun's elevation through the gallery's day, as a hairline, with the
    horizon ruled across and the sun where it stands at `now`: the part of
    one long curve that falls in this frame. */
export function sunPath(o: PathOptions) {
  const c = ink(o.sky);
  // Each line's colour, its own across the middle of the frame and halfway
  // to its neighbour's at each seam.
  const across = (key: "soft" | "hair") => {
    const left = o.neighbours?.left
      ? mixColor(c[key], ink(o.neighbours.left)[key], 0.5)
      : c[key];
    const right = o.neighbours?.right
      ? mixColor(c[key], ink(o.neighbours.right)[key], 0.5)
      : c[key];
    return [
      [0, left],
      [EDGE_REACH, c[key]],
      [1 - EDGE_REACH, c[key]],
      [1, right],
    ] as [number, string][];
  };
  // The stretch of the day this frame spans, from its left edge to its
  // right. The curve runs on past both edges at the same scale, to meet its
  // neighbours'.
  const start = GALLERY_START + (o.index * GALLERY_SPAN) / o.count;
  const end = GALLERY_START + ((o.index + 1) * GALLERY_SPAN) / o.count;
  const perPixel = (end - start) / o.width;
  const xOf = (t: number) => (t - start) / perPixel;
  const yOf = (alt: number) =>
    o.top +
    ((ALTITUDE_RANGE.max - alt) / (ALTITUDE_RANGE.max - ALTITUDE_RANGE.min)) *
      o.height;
  const alt = (t: number) =>
    getPosition(new Date(t), PLACE.latitude, PLACE.longitude).altitude;
  const step = perPixel * 2;
  const from = start - 20 * perPixel;
  const to = end + 20 * perPixel;
  const points: string[] = [];
  for (let t = from; t <= to; t += step)
    points.push(`${xOf(t).toFixed(1)},${yOf(alt(t)).toFixed(1)}`);
  const horizon = yOf(0);

  const marks: string[] = [];
  if (o.labels !== false) {
    const cycles = [cycleOn(DATE), cycleOn({ ...DATE, day: DATE.day + 1 })];
    const named: [number, string][] = [
      [+cycles[0].sunrise, "Sunrise"],
      [+midday(cycles[0]), "Midday"],
      [+cycles[0].sunset, "Sunset"],
      [
        +cycles[0].sunset + (+cycles[0].nextSunrise - +cycles[0].sunset) / 2,
        "Midnight",
      ],
      [+cycles[0].nextSunrise, "Sunrise"],
    ];
    for (const [t, name] of named) {
      const x = xOf(t);
      if (x < -1 || x > o.width + 1) continue;
      // A name near an edge is set inside it rather than centred on its
      // mark, so a crossing at a seam is named in full on both sides.
      const edge = 46;
      const align =
        x < edge
          ? `left:${Math.max(4 - x, 4)}px;text-align:left`
          : x > o.width - edge
            ? `right:${Math.max(4 - (o.width - x), 4)}px;text-align:right`
            : "left:0;transform:translateX(-50%);text-align:center";
      const crossing = name === "Sunrise" || name === "Sunset";
      const y = crossing ? horizon : yOf(alt(t));
      // Crossings are named above the horizon; midday under the curve's
      // crest and midnight over its trough, inside the arc, where there's
      // room between the curve and the horizon.
      const above = crossing || name === "Midnight";
      marks.push(`<div style="position:absolute;left:${x}px;top:${y}px;width:0;height:0">
        <div style="position:absolute;left:-0.5px;${above ? `bottom:${crossing ? 0 : 6}px;height:${crossing ? 18 : 10}px` : `top:6px;height:10px`};width:1px;background:${c.faint}"></div>
        <div style="position:absolute;${align};${above ? `bottom:${crossing ? 24 : 20}px` : "top:20px"};font:500 7.5px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase;color:${c.soft};white-space:nowrap">${name}<br><span style="color:${c.faint};letter-spacing:.06em">${clock(new Date(t))}</span></div>
      </div>`);
    }
  }

  const { x: sx, y: sy } = sunPlace(o);
  const up = alt(o.now) > -0.833;
  const sun = up
    ? `<div style="position:absolute;left:${sx - 7}px;top:${sy - 7}px;width:14px;height:14px;border-radius:50%;background:radial-gradient(circle at 40% 35%, #fff6dc, #fbc96f 60%, #f0a35e);box-shadow:0 0 0 4px rgba(255,214,140,.25), 0 0 26px 8px rgba(255,200,120,.45)"></div>`
    : `<div style="position:absolute;left:${sx - 6}px;top:${sy - 6}px;width:12px;height:12px;border-radius:50%;border:1.5px solid ${c.text};background:transparent;box-shadow:0 0 18px 2px rgba(255,255,255,.15)"></div>`;

  return `<div style="position:absolute;inset:0;pointer-events:none">
    <div style="position:absolute;left:0;top:${horizon - 0.5}px;width:${o.width}px;height:1px;background:linear-gradient(to right, ${across(
      "hair",
    )
      .map(([at, colour]) => `${colour} ${at * 100}%`)
      .join(", ")})"></div>
    <svg width="${o.width}" height="${o.frameHeight}" style="position:absolute;inset:0;overflow:visible">
      <defs><linearGradient id="sun-path" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${o.width}" y2="0">${across(
        "soft",
      )
        .map(([at, colour]) => `<stop offset="${at}" stop-color="${colour}"/>`)
        .join("")}</linearGradient></defs>
      <polyline points="${points.join(" ")}" fill="none" stroke="url(#sun-path)" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    ${marks.join("")}
    ${sun}
  </div>`;
}

/* ── Type ───────────────────────────────────────────────────────────────── */

/** A headline in Instrument Serif, with `*words*` set in its italic. */
export function headline(
  text: string,
  size: number,
  color: string,
  extra = "",
) {
  const html = text.replace(
    /\*([^*]+)\*/g,
    `<em style="font-style:italic">$1</em>`,
  );
  return `<div style="font:400 ${size}px/${(size * 1.02).toFixed(1)}px var(--display);letter-spacing:-.012em;color:${color};text-wrap:balance;${extra}">${html}</div>`;
}

/** The small line of facts at a frame's head: the clock, and the reading. */
export function kicker(now: number, color: string, faint: string, size = 9.5) {
  const { reading } = readingsAt(new Date(now));
  return `<div style="display:flex;justify-content:space-between;align-items:baseline;font:500 ${size}px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:${color}">
    <span>${clock(new Date(now))}<span style="color:${faint}">&nbsp;&nbsp;Lyon</span></span>
    <span>${reading.display} <span style="color:${faint}">${reading.label}</span></span>
  </div>`;
}

/** The mark: a circle in three layers, golden hour over twilight over
    night, as the app's icon has it. */
export const mark = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32" style="display:block"><circle cx="16" cy="16" r="15" fill="#e59b94"/><path d="M1.858 11A15 15 0 0 1 30.142 11Z" fill="#fad18a"/><path d="M30.142 21A15 15 0 0 1 1.858 21Z" fill="#6778aa"/></svg>`;
