/**
 * Sun Cycle, the primary set: one day in Lyon, in two screenshots, one by
 * day and one by night. Each is painted in the sky of its moment, and the
 * sun's real path through that day runs across the tops of both, unbroken,
 * with the sun where it stands in each, so the pair reads as the whole
 * cycle, sunrise to sunrise. The app on each screen shows that same moment.
 */
import type { Frame } from "../frame.ts";
import { DATE, HOUR, MINUTE, at, cycleOn } from "../model.ts";
import { skyFor, skyHTML } from "../sky.ts";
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
  DAY_AND_NIGHT,
  headline,
  ink,
  kicker,
  phone,
  sunPath,
  tablet,
} from "../compose.ts";

const c = cycleOn(DATE);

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
    slug: "01-day",
    now: at(DATE, 10, 52),
    title: "Your day begins at *sunrise.*",
    line: "Every hour is counted from the horizon: 3:00 PR is three hours past sunrise, with the clock beneath.",
    body: (now, w, h) => {
      // From just before sunrise, so the page shows where the day begins.
      const top = +c.sunrise - 30 * MINUTE;
      const screen = dayScreen({ date: DATE, now, top });
      // The gutter's `3:00 PR`, three hours after sunrise.
      const fy = 149 + ((+c.sunrise + 3 * HOUR - top) / HOUR) * 60;
      return `${screenFor(screen, w, h * 0.45)}
        ${loupe(screen, 40, fy, 2.4, w * 0.36, w, h * 0.45, 1, w * 0.04)}`;
    },
  },
  {
    slug: "02-night",
    now: at(DATE, 23, 5),
    title: "How long *until sunrise,* at a glance.",
    line: "On the Lock Screen, a ring fills through the night as the count runs down to morning.",
    body: (now, w, h) => screenFor(lockScreen(now), w, h * 0.45),
  },
];

/** The set at a display size, in points. */
export function sunCycleFrames(
  dir: string,
  w: number,
  h: number,
  scale: number,
): Frame[] {
  return MOMENTS.map((m, index) => ({
    file: `${dir}/${m.slug}`,
    width: w,
    height: h,
    scale,
    html: () => {
      const sky = skyFor(new Date(m.now), { x: 0.5, y: 0.28 });
      const c = ink(sky);
      const pad = w * 0.068;
      return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
        ${skyHTML(sky, { width: w, height: h, grain: 1 })}
        ${sunPath({ index, count: MOMENTS.length, width: w, top: h * 0.088, height: h * 0.135, now: m.now, sky, frameHeight: h, windows: DAY_AND_NIGHT })}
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
    slug: "01-day",
    now: at(DATE, 10, 52),
    title: "Your days, *sunrise to sunrise.*",
    line: "Each day shaded by its own light, and every hour counted from the horizon, with the clock beneath.",
    body: (now, w, h) =>
      tabletOn(
        weekScreen({
          date: DATE,
          now,
          top: +c.sunrise - 50 * MINUTE,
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
    slug: "02-night",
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
];

const tabletOn = (screen: string, w: number, h: number) =>
  `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.43}px">${tablet(screen, w * 0.86)}</div>`;

export function ipadFrames(
  dir: string,
  w: number,
  h: number,
  scale: number,
): Frame[] {
  return IPAD.map((m, index) => ({
    file: `${dir}/${m.slug}`,
    width: w,
    height: h,
    scale,
    html: () => {
      const sky = skyFor(new Date(m.now), { x: 0.4, y: 0.25 });
      const c = ink(sky);
      const pad = w * 0.07;
      return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
        ${skyHTML(sky, { width: w, height: h, grain: 1 })}
        ${sunPath({ index, count: IPAD.length, width: w, top: h * 0.085, height: h * 0.11, now: m.now, sky, frameHeight: h, windows: DAY_AND_NIGHT })}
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

/** The watch face itself, full-screen, once by day and once by night: App
    Store Connect wants the display as it is, so there's nothing round it. */
const WATCH: [string, number, boolean?][] = [
  ["01-day", at(DATE, 13, 38)],
  ["02-night", at(DATE, 23, 5)],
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
