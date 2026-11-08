/**
 * Sun Cycle, the primary set: the gallery is one day in Lyon. Each
 * screenshot is a window of it, painted in the sky of its moment, and the
 * sun's real path through that day runs across the top of all of them,
 * unbroken, with the sun where it stands in each. Swiping through the
 * screenshots is watching the day go by, sunrise to sunrise, and the app on
 * each screen is showing that same moment. Each part of the day has one
 * frame: sunrise, day, golden hour, twilight, night and dawn.
 */
import type { CalendarDate } from "@horizon-time/core";
import type { Frame } from "../frame.ts";
import { DATE, HOUR, MINUTE, addDays, at, cycleOn, midday } from "../model.ts";
import { fieldScheme, skyFor, skyHTML } from "../sky.ts";
import {
  dayScreen,
  lockScreen,
  skyWidget,
  watchFace,
  waveDrawing,
  weekScreen,
  WIDGET_SIZE,
} from "../ios.ts";
import {
  GALLERY_SPAN,
  GALLERY_START,
  headline,
  ink,
  kicker,
  phone,
  sunPath,
  sunPlace,
  tablet,
} from "../compose.ts";

const c = cycleOn(DATE);
const NEXT: CalendarDate = addDays(DATE, 1);

interface Moment {
  slug: string;
  /** The moment, which must fall in this frame's window of the day. */
  now: number;
  title: string;
  line: string;
  /** What the frame shows below its words, at the frame's width. */
  body: (now: number, w: number, h: number) => string;
}

const screenFor = (screen: string, w: number, top: number) =>
  `<div style="position:absolute;left:${(w - w * 0.8) / 2}px;top:${top}px">${phone(screen, w * 0.8)}</div>`;

/** Where the phone of `screenFor` puts the point (x, y) of its screen. */
const onPhone = (x: number, y: number, w: number, top: number) => {
  const s = (w * 0.8) / 458;
  return { x: (w - w * 0.8) / 2 + (9 + x) * s, y: top + (9 + y) * s, scale: s };
};

/** A lens over part of a phone's screen, enlarging what's under it: the
    point (fx, fy) of a screen drawn at 440 × 956, centred, at `zoom` times
    its size on the phone. Round, or a capsule `wide` times as wide. */
function loupe(
  screen: string,
  fx: number,
  fy: number,
  zoom: number,
  size: number,
  w: number,
  top: number,
  wide = 1,
  dx = 0,
) {
  const at = onPhone(fx, fy, w, top);
  const k = zoom * at.scale;
  const width = size * wide;
  return `<div style="position:absolute;left:${at.x - width / 2 + dx}px;top:${at.y - size / 2}px;width:${width}px;height:${size}px;border-radius:${size / 2}px;overflow:hidden;background:#fff;box-shadow:0 0 0 1px rgba(20,18,16,.18), 0 0 0 ${size * 0.035}px rgba(255,255,255,.7), 0 24px 60px rgba(20,16,30,.3)">
    <div style="position:absolute;left:${width / 2 - dx - fx * k}px;top:${size / 2 - fy * k}px;width:440px;height:956px;transform:scale(${k});transform-origin:0 0">${screen}</div>
  </div>`;
}

export const MOMENTS: Moment[] = [
  {
    slug: "01-sunrise",
    now: +c.sunrise + 15 * MINUTE,
    title: "Your day begins at *sunrise.*",
    line: "Your calendar, laid out from one sunrise to the next.",
    body: (now, w, h) =>
      screenFor(
        dayScreen({ date: DATE, now, top: +c.sunrise - 70 * MINUTE }),
        w,
        h * 0.45,
      ),
  },
  {
    slug: "02-day",
    now: at(DATE, 13, 38),
    title: "Every hour, counted from *the horizon.*",
    line: "Up from sunrise, then down to sunset: the count turns at midday, with the clock beneath.",
    body: (now, w, h) => {
      const top = at(DATE, 11, 20);
      const screen = dayScreen({ date: DATE, now, top });
      // The gutter at midday, where `PR` gives way to `TS`.
      const fy = 149 + ((+midday(c) - top) / HOUR) * 60;
      return `${screenFor(screen, w, h * 0.45)}
        ${loupe(screen, 46, fy, 1.4, w * 0.42, w, h * 0.45, 1, w * 0.06)}`;
    },
  },
  {
    slug: "03-week",
    now: +c.sunset - 30 * MINUTE,
    title: "Seven days, each in *its own light.*",
    line: "Golden hour, twilight and night, shaded as they fall where you are.",
    body: (now, w, h) =>
      screenFor(
        weekScreen({ date: DATE, now, top: at(DATE, 13, 10) }),
        w,
        h * 0.45,
      ),
  },
  {
    slug: "04-widgets",
    now: +c.sunset + 40 * MINUTE,
    title: "The sky as it stands, *on your Home Screen.*",
    line: "Widgets paint the sky where you are: sun, clouds and stars.",
    body: (now, w, h) => {
      const k = (w * 0.74) / WIDGET_SIZE.large[0];
      const small = (w * 0.74 - 16) / 2;
      const ks = small / WIDGET_SIZE.small[0];
      return `<div style="position:absolute;left:${w * 0.13}px;top:${h * 0.45}px;display:flex;flex-direction:column;gap:16px">
        <div style="width:${364 * k}px;height:${382 * k}px"><div style="transform:scale(${k});transform-origin:0 0">${skyWidget("large", now)}</div></div>
        <div style="display:flex;gap:16px">
          <div style="width:${small}px;height:${small}px"><div style="transform:scale(${ks});transform-origin:0 0">${skyWidget("small", now)}</div></div>
          <div style="width:${small}px;height:${small}px;border-radius:${24 * ks}px;background:#000;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.12), 0 10px 40px rgba(0,0,0,.18)">${waveDrawing(now, small, small, "full", 2 * ks)}</div>
        </div>
      </div>`;
    },
  },
  {
    slug: "05-night",
    now: at(NEXT, 0, 45),
    title: "How long *until sunrise,* at a glance.",
    line: "On the Lock Screen, a ring fills through the night as the count runs down to morning.",
    body: (now, w, h) => screenFor(lockScreen(now), w, h * 0.45),
  },
  {
    slug: "06-privacy",
    now: at(NEXT, 6, 50),
    title: "Reads your calendar. *Never writes to it.*",
    line: "Your approximate location is enough, and it never leaves your iPhone.",
    body: (now, w, h) =>
      screenFor(
        dayScreen({ date: NEXT, now, look: "dark", top: at(NEXT, 4, 40) }),
        w,
        h * 0.45,
      ),
  },
];

/** The gallery's sky, one sky across all its frames, lit by every frame's
    sun where the path draws it (`SkyField`), so the light runs on across
    the gaps between screenshots in arcs round each sun. Each frame's text
    takes the scheme the sky calls for where the text sits. */
function litFrames(
  moments: Moment[],
  w: number,
  h: number,
  path: { top: number; height: number },
  focus: { x: number; y: number },
  /** Where the headline and its line sit, as fractions of the frame. */
  text: { left: number; top: number; right: number; bottom: number },
) {
  const suns = moments.map((m, index) => {
    const place = sunPlace({
      index,
      count: moments.length,
      width: w,
      now: m.now,
      ...path,
    });
    return {
      sky: skyFor(new Date(m.now), focus),
      x: index * w + place.x,
      y: place.y,
      local: place.x,
      altitude: place.altitude,
    };
  });
  const fields = moments.map((_, i) => ({
    suns,
    offset: i * w,
    width: w,
    height: h,
    start: GALLERY_START,
    span: GALLERY_SPAN,
    count: moments.length,
  }));
  const skies = suns.map((sun, i) => ({
    ...sun.sky,
    scheme: fieldScheme(fields[i], {
      left: text.left * w,
      top: text.top * h,
      right: text.right * w,
      bottom: text.bottom * h,
    }),
  }));
  return moments.map((_, i) => ({
    sky: skies[i],
    field: fields[i],
    skies: { left: skies[i - 1], right: skies[i + 1] },
  }));
}

/** The set at a display size, in points. */
export function sunCycleFrames(
  dir: string,
  w: number,
  h: number,
  scale: number,
): Frame[] {
  const PATH = { top: h * 0.088, height: h * 0.135 };
  const lit = litFrames(
    MOMENTS,
    w,
    h,
    PATH,
    { x: 0.3, y: 0.31 },
    { left: 0.07, top: 0.27, right: 0.8, bottom: 0.4 },
  );

  return MOMENTS.map((m, index) => ({
    file: `${dir}/${m.slug}`,
    width: w,
    height: h,
    scale,
    html: () => {
      const { sky, field, skies } = lit[index];
      const c = ink(sky);
      const pad = w * 0.068;
      return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
        ${skyHTML(sky, { width: w, height: h, grain: 1, field })}
        ${sunPath({ index, count: MOMENTS.length, width: w, ...PATH, now: m.now, sky, frameHeight: h, neighbours: skies })}
        <div style="position:absolute;left:${pad}px;right:${pad}px;top:${h * 0.045}px">${kicker(m.now, c.soft, c.faint)}</div>
        <div style="position:absolute;left:${pad}px;right:${pad}px;top:${h * 0.27}px">
          ${headline(m.title, w * 0.094, c.text)}
          <div style="margin-top:${h * 0.014}px;font:400 ${w * 0.0315}px/1.42 var(--sf);color:${c.soft};max-width:${w * 0.8}px;text-wrap:pretty">${m.line}</div>
        </div>
        ${m.body(m.now, w, h)}
      </div>`;
    },
  }));
}

/* ── iPad ───────────────────────────────────────────────────────────────── */

const IPAD: Moment[] = [
  {
    slug: "01-sunrise",
    now: +c.sunrise + 15 * MINUTE,
    title: "Your day begins at *sunrise.*",
    line: "Your calendar, laid out from one sunrise to the next, every hour told from the horizon.",
    body: (now, w, h) =>
      tabletOn(
        dayScreen({
          date: DATE,
          now,
          top: +c.sunrise - 70 * MINUTE,
          tablet: true,
          width: 1032,
          height: 1376,
        }),
        w,
        h,
      ),
  },
  {
    slug: "02-midday",
    now: at(DATE, 13, 38),
    title: "At midday, the count *turns.*",
    line: "Up from sunrise, then down to sunset. Each event shows its start both ways, and on the clock.",
    body: (now, w, h) =>
      tabletOn(
        dayScreen({
          date: DATE,
          now,
          top: at(DATE, 9, 50),
          tablet: true,
          width: 1032,
          height: 1376,
        }),
        w,
        h,
      ),
  },
  {
    slug: "03-week",
    now: +c.sunset - 30 * MINUTE,
    title: "Seven days, each in *its own light.*",
    line: "Golden hour, twilight and night, shaded as they fall where you are, so you can watch the days draw in.",
    body: (now, w, h) =>
      tabletOn(
        weekScreen({
          date: DATE,
          now,
          top: at(DATE, 8, 50),
          tablet: true,
          width: 1032,
          height: 1376,
          hourHeight: 56,
        }),
        w,
        h,
      ),
  },
  {
    slug: "04-widgets",
    now: at(DATE, 23, 5),
    title: "The sky as it stands, *on your Home Screen.*",
    line: "Widgets paint the sky where you are, stars and all, with the reading and its flipside.",
    body: (now, w, h) => {
      const k = (w * 0.48) / WIDGET_SIZE.large[0];
      const small = (w * 0.36 - 20) / 2;
      const ks = small / WIDGET_SIZE.small[0];
      const km = (w * 0.36) / WIDGET_SIZE.medium[0];
      return `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.43}px;display:flex;gap:20px;align-items:flex-start">
        <div style="width:${364 * k}px;height:${382 * k}px"><div style="transform:scale(${k});transform-origin:0 0">${skyWidget("large", now)}</div></div>
        <div style="display:flex;flex-direction:column;gap:20px">
          <div style="width:${364 * km}px;height:${170 * km}px"><div style="transform:scale(${km});transform-origin:0 0">${skyWidget("medium", now)}</div></div>
          <div style="display:flex;gap:20px">
            <div style="width:${small}px;height:${small}px"><div style="transform:scale(${ks});transform-origin:0 0">${skyWidget("small", now)}</div></div>
            <div style="width:${small}px;height:${small}px;border-radius:${24 * ks}px;background:#000;overflow:hidden;box-shadow:0 0 0 1px rgba(255,255,255,.12), 0 10px 40px rgba(0,0,0,.18)">${waveDrawing(now, small, small, "full", 2 * ks)}</div>
          </div>
        </div>
      </div>`;
    },
  },
  {
    slug: "05-privacy",
    now: at(NEXT, 6, 50),
    title: "Reads your calendar. *Never writes to it.*",
    line: "Your approximate location is enough to find the sun, and it never leaves your iPad.",
    body: (now, w, h) =>
      tabletOn(
        weekScreen({
          date: NEXT,
          now,
          look: "dark",
          top: at(NEXT, 4, 0),
          tablet: true,
          width: 1032,
          height: 1376,
          hourHeight: 56,
        }),
        w,
        h,
      ),
  },
];

const tabletOn = (screen: string, w: number, h: number) =>
  `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.43}px">${tablet(screen, w * 0.86)}</div>`;

export function ipadFrames(
  dir: string,
  w: number,
  h: number,
  scale: number,
): Frame[] {
  const PATH = { top: h * 0.085, height: h * 0.11 };
  const lit = litFrames(
    IPAD,
    w,
    h,
    PATH,
    { x: 0.25, y: 0.28 },
    { left: 0.07, top: 0.25, right: 0.93, bottom: 0.34 },
  );
  return IPAD.map((m, index) => ({
    file: `${dir}/${m.slug}`,
    width: w,
    height: h,
    scale,
    html: () => {
      const { sky, field, skies } = lit[index];
      const c = ink(sky);
      const pad = w * 0.07;
      return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
        ${skyHTML(sky, { width: w, height: h, grain: 1, field })}
        ${sunPath({ index, count: IPAD.length, width: w, ...PATH, now: m.now, sky, frameHeight: h, neighbours: skies })}
        <div style="position:absolute;left:${pad}px;right:${pad}px;top:${h * 0.04}px">${kicker(m.now, c.soft, c.faint, 11)}</div>
        <div style="position:absolute;left:${pad}px;right:${pad}px;top:${h * 0.25}px;display:flex;gap:${w * 0.05}px;align-items:flex-end">
          <div style="flex:1.25">${headline(m.title, w * 0.062, c.text)}</div>
          <div style="flex:1;font:400 ${w * 0.0185}px/1.45 var(--sf);color:${c.soft};padding-bottom:${w * 0.008}px;text-wrap:pretty">${m.line}</div>
        </div>
        ${m.body(m.now, w, h)}
      </div>`;
    },
  }));
}

/* ── Apple Watch ────────────────────────────────────────────────────────── */

/** The watch face itself, full-screen, through the day, one face for each
    part of it: App Store Connect wants the display as it is, so there's
    nothing round it. */
const WATCH: [string, number, boolean?][] = [
  ["01-sunrise", +c.sunrise + 15 * MINUTE],
  ["02-midday", at(DATE, 13, 38)],
  ["03-golden-hour", +c.sunset - 30 * MINUTE],
  ["04-dusk", +c.sunset + 24 * MINUTE],
  ["05-night", at(DATE, 23, 5)],
];

export function watchFrames(
  dir: string,
  w: number,
  h: number,
  scale: number,
  radius: number,
): Frame[] {
  return WATCH.map(([slug, now, dimmed]) => ({
    file: `${dir}/${slug}`,
    width: w,
    height: h,
    scale,
    // The display is a rectangle; its corners are the watch's, so the
    // capture's are left square and black, as a screenshot's are.
    html: () =>
      `<div style="width:${w}px;height:${h}px;background:#000">${watchFace(now, { width: w, height: h, radius, dimmed })}</div>`,
  }));
}
