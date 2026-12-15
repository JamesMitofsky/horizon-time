/**
 * Almanac, the alternate set, for testing against Sun Cycle with App Store
 * Connect's product page optimisation: the gallery as the plates of an
 * almanac. Warm paper, black ink, a running head and folio on every page,
 * the app's screens set as plates with their figure captions, and the four
 * words of Horizon Time given dictionary entries. Where Sun Cycle shows the
 * day happening, Almanac explains it, for people who read before they tap.
 *
 * Also here: one sample frame each for the two directions explored and not
 * taken, Instrument and Horizon (see README.md).
 */
import { getPosition } from "suncalc";
import type { CalendarDate } from "@horizon-time/core";
import type { Frame } from "../frame.ts";
import {
  DATE,
  HOUR,
  MINUTE,
  PLACE,
  addDays,
  at,
  clock,
  cycleOn,
  readingsAt,
} from "../model.ts";
import {
  dayScreen,
  lockScreen,
  skyWidget,
  weekScreen,
  WIDGET_SIZE,
} from "../ios.ts";
import { skyFor, skyHTML } from "../sky.ts";
import { headline, mark, phone } from "../compose.ts";
import paperNoise from "../../../web/src/assets/sky/paper-noise.webp";

const c = cycleOn(DATE);
const NEXT: CalendarDate = addDays(DATE, 1);

const PAPER = "#F1EADC";
const INK = "#1B1915";
const SOFT = "rgba(27,25,21,.62)";
const FAINT = "rgba(27,25,21,.3)";
const ROSE = "#C9604A";

const ROMAN = ["I", "II", "III", "IV", "V", "VI"];

/** A screen set as a plate: the screen alone, edged in ink, cropped to
    `crop` (in the screen's points) and drawn `width` wide. */
function plate(
  screen: string,
  width: number,
  crop = { x: 0, y: 0, w: 440, h: 956 },
  radius = 0,
) {
  const k = width / crop.w;
  return `<div style="position:relative;width:${width}px;height:${crop.h * k}px;overflow:hidden;border-radius:${radius}px;box-shadow:0 0 0 .75px ${INK}, 0 0 0 5px ${PAPER}, 0 0 0 5.75px ${FAINT}">
    <div style="position:absolute;left:${-crop.x * k}px;top:${-crop.y * k}px;width:440px;height:956px;transform:scale(${k});transform-origin:0 0">${screen}</div>
  </div>`;
}

/** A figure's caption, in the serif's italic. */
const caption = (n: string, text: string, size: number) =>
  `<div style="font:italic 400 ${size}px/1.35 var(--display);color:${SOFT}"><span style="font-style:normal;font-family:var(--mono);font-size:${size * 0.62}px;letter-spacing:.16em;color:${INK};text-transform:uppercase">Fig. ${n}</span>&ensp;${text}</div>`;

/** A dictionary entry for one of the words. */
const entry = (
  word: string,
  pron: string,
  gloss: string,
  example: string,
  size: number,
) =>
  `<div style="padding:${size * 0.55}px 0;border-top:.75px solid ${FAINT}">
    <div style="font:400 ${size * 1.55}px/1 var(--display);color:${INK}">${word}&ensp;<span style="font:400 ${size * 0.62}px var(--mono);letter-spacing:.08em;color:${SOFT}">${pron}&ensp;<i style="font:italic 400 ${size}px var(--display)">n.</i></span></div>
    <div style="margin-top:${size * 0.35}px;font:400 ${size}px/1.4 var(--sf);color:${INK}">${gloss} <span style="color:${SOFT}">${example}</span></div>
  </div>`;

interface Page {
  slug: string;
  title: string;
  body: (w: number, h: number) => string;
}

const PAGES: Page[] = [
  {
    slug: "01-sunrise-to-sunrise",
    title: "A calendar that keeps *the sun’s hours.*",
    body: (w, h) => {
      const now = +c.sunrise + 15 * MINUTE;
      const pw = w * 0.62;
      return `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.34}px">${plate(dayScreen({ date: DATE, now, top: +c.sunrise - 70 * MINUTE }), pw, { x: 0, y: 0, w: 440, h: 956 * 0.86 }, 6)}</div>
        <div style="position:absolute;left:${w * 0.07 + pw + w * 0.05}px;right:${w * 0.06}px;top:${h * 0.36}px;font:400 ${w * 0.029}px/1.5 var(--sf);color:${INK}">
          <div style="font:500 ${w * 0.019}px var(--mono);letter-spacing:.16em;color:${ROSE};margin-bottom:${w * 0.02}px">NOTE</div>
          Each page runs from one sunrise to the next. The day turns over in the dark, not at midnight.
          <div style="margin-top:${w * 0.05}px;color:${SOFT}">Sunrise in Lyon on 30 September: <span style="font-family:var(--mono);color:${INK}">${clock(c.sunrise)}</span></div>
        </div>
        <div style="position:absolute;left:${w * 0.07}px;width:${pw}px;top:${h * 0.34 + (956 * 0.86 * pw) / 440 + 16}px">${caption("1", "The day view, a quarter hour after sunrise.", w * 0.031)}</div>`;
    },
  },
  {
    slug: "02-four-words",
    title: "Four words for *the whole of the day.*",
    body: (w, h) => {
      const now = at(DATE, 10, 52);
      const s = w * 0.031;
      const pw = w * 0.36;
      return `<div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07 + pw + w * 0.05}px;top:${h * 0.335}px">
          ${entry("pastrise", "pæst·raɪz", "Time since the sun rose.", "3:00 pastrise", s)}
          ${entry("tilset", "tɪl·sɛt", "Time left until it sets.", "1:12 tilset", s)}
          ${entry("pastset", "pæst·sɛt", "Time since it set.", "0:40 pastset", s)}
          ${entry("tilrise", "tɪl·raɪz", "Time left until it rises.", "4:28 tilrise", s)}
          <div style="border-top:.75px solid ${FAINT}"></div>
        </div>
        <div style="position:absolute;right:${w * 0.07}px;top:${h * 0.345}px">${plate(dayScreen({ date: DATE, now, top: at(DATE, 8, 55) }), pw, { x: 0, y: 150, w: 170, h: 470 }, 4)}</div>
        <div style="position:absolute;right:${w * 0.07}px;width:${pw}px;top:${h * 0.345 + (470 * pw) / 170 + 14}px">${caption("2", "The gutter, counted from the nearer crossing.", w * 0.028)}</div>`;
    },
  },
  {
    slug: "03-both-ways",
    title: "Every event, told *both ways.*",
    body: (w, h) => {
      const now = at(DATE, 13, 38);
      const screen = dayScreen({ date: DATE, now, top: at(DATE, 11, 20) });
      const pw = w * 0.86;
      const { reading, flipside } = readingsAt(new Date(at(DATE, 12, 45)));
      return `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.33}px">${plate(screen, pw, { x: 70, y: 220, w: 370, h: 300 }, 4)}</div>
        <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.33 + (300 * pw) / 370 + 16}px">${caption("3", "Lunch at 12:45, its reading and, in brackets, its flipside.", w * 0.031)}</div>
        <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.72}px;display:grid;grid-template-columns:1fr 1fr;gap:${w * 0.05}px;font:400 ${w * 0.028}px/1.45 var(--sf);color:${INK}">
          <div><div style="font:400 ${w * 0.075}px/1 var(--display)">${reading.display}</div><div style="font:italic 400 ${w * 0.04}px var(--display);color:${SOFT}">${reading.label}</div><div style="margin-top:8px;color:${SOFT}">The reading: from the nearer crossing.</div></div>
          <div><div style="font:400 ${w * 0.075}px/1 var(--display)">${flipside.display}</div><div style="font:italic 400 ${w * 0.04}px var(--display);color:${SOFT}">${flipside.label}</div><div style="margin-top:8px;color:${SOFT}">The flipside: the same moment, from the farther.</div></div>
        </div>`;
    },
  },
  {
    slug: "04-the-week",
    title: "The week, shaded by *its own light.*",
    body: (w, h) => {
      const now = +c.sunset - 30 * MINUTE;
      const pw = w * 0.86;
      return `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.33}px">${plate(weekScreen({ date: DATE, now, top: at(DATE, 13, 10) }), pw, { x: 0, y: 0, w: 440, h: 640 }, 6)}</div>
        <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.33 + (640 * pw) / 440 + 16}px">${caption("4", "Golden hour, then twilight, then night: a little earlier each evening.", w * 0.031)}</div>`;
    },
  },
  {
    slug: "05-the-sky",
    title: "The sky, *as it stands,* where you are.",
    body: (w, h) => {
      const now = +c.sunset + 24 * MINUTE;
      const k = (w * 0.86) / WIDGET_SIZE.large[0];
      return `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.335}px;width:${364 * k}px;height:${382 * k}px"><div style="transform:scale(${k});transform-origin:0 0">${skyWidget("large", now)}</div></div>
        <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.335 + 382 * k + 18}px">${caption("5", `The large widget at ${clock(new Date(now))}, twenty-four minutes past sunset.`, w * 0.031)}</div>
        <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.335 + 382 * k + 70}px;font:400 ${w * 0.028}px/1.5 var(--sf);color:${SOFT}">The colours follow the sun’s height, not the clock: blue by day, warm at the crossing, rose and then lavender through twilight.</div>`;
    },
  },
  {
    slug: "06-private",
    title: "It reads your calendar, and *never writes to it.*",
    body: (w, h) => {
      const now = at(DATE, 23, 5);
      const pw = w * 0.5;
      return `<div style="position:absolute;left:${w * 0.07}px;top:${h * 0.34}px">${plate(lockScreen(now), pw, { x: 0, y: 0, w: 440, h: 956 }, 22)}</div>
        <div style="position:absolute;left:${w * 0.07 + pw + w * 0.06}px;right:${w * 0.07}px;top:${h * 0.35}px;font:400 ${w * 0.029}px/1.5 var(--sf);color:${INK}">
          ${[
            ["Calendar", "Read only. Nothing is changed or added."],
            ["Location", "Approximate. It never leaves your iPhone."],
            ["Account", "None. No sign-in, no tracking."],
          ]
            .map(
              ([k, v]) =>
                `<div style="padding:${w * 0.025}px 0;border-top:.75px solid ${FAINT}"><div style="font:500 ${w * 0.019}px var(--mono);letter-spacing:.16em;text-transform:uppercase;color:${ROSE}">${k}</div><div style="margin-top:4px">${v}</div></div>`,
            )
            .join("")}
          <div style="border-top:.75px solid ${FAINT}"></div>
        </div>
        <div style="position:absolute;left:${w * 0.07}px;width:${pw}px;top:${h * 0.34 + (956 * pw) / 440 + 16}px">${caption("6", "The Lock Screen at 23:05.", w * 0.028)}</div>`;
    },
  },
];

export function almanacFrames(
  dir: string,
  w: number,
  h: number,
  scale: number,
): Frame[] {
  return PAGES.map((p, i) => ({
    file: `${dir}/${p.slug}`,
    width: w,
    height: h,
    scale,
    html: () => `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden;background:${PAPER} url(${paperNoise}) repeat;background-size:128px">
      <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.05}px;display:flex;justify-content:space-between;align-items:center;font:500 ${w * 0.019}px/1 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:${SOFT};padding-bottom:${h * 0.012}px;border-bottom:.75px solid ${INK}">
        <span style="display:flex;align-items:center;gap:8px">${mark(w * 0.03)}Horizon Time &amp; Calendar</span><span>Plate ${ROMAN[i]}</span>
      </div>
      <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;top:${h * 0.115}px">${headline(p.title, w * 0.098, INK)}</div>
      <div style="position:absolute;inset:0;transform:translateY(${-h * 0.065}px)">${p.body(w, h)}</div>
      <div style="position:absolute;left:${w * 0.07}px;right:${w * 0.07}px;bottom:${h * 0.035}px;display:flex;justify-content:space-between;font:500 ${w * 0.019}px/1 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:${FAINT}">
        <span>Lyon · 45.76° N · 4.84° E</span><span>${i + 1} / ${PAGES.length}</span>
      </div>
    </div>`,
  }));
}

/* ── Directions not taken ───────────────────────────────────────────────── */

/** Instrument: a technical sheet. The sun's path drawn as a polar chart of
    the sky, crossings ruled in orange, everything annotated in mono. */
function instrument(w: number, h: number) {
  const now = +c.sunset - 30 * MINUTE;
  const cx = w / 2;
  const cy = h * 0.36;
  const r = w * 0.36;
  const pos = (t: number) => {
    const p = getPosition(new Date(t), PLACE.latitude, PLACE.longitude);
    const rr = r * (1 - Math.max(-20, p.altitude) / 90) * (90 / 110);
    const az = (p.azimuth * Math.PI) / 180;
    return [cx + rr * Math.sin(az), cy - rr * Math.cos(az)];
  };
  const pts: string[] = [];
  for (
    let t = +c.sunrise - 2 * HOUR;
    t <= +c.sunset + 2 * HOUR;
    t += 5 * MINUTE
  )
    pts.push(
      pos(t)
        .map((v) => v.toFixed(1))
        .join(","),
    );
  const [sx, sy] = pos(now);
  const [rx, ry] = pos(+c.sunrise);
  const [tx, ty] = pos(+c.sunset);
  const horizonR = r * (90 / 110);
  const { reading, flipside } = readingsAt(new Date(now));
  const line = "rgba(232,228,218,.5)";
  return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#111214;color:#E8E4DA;font-family:var(--mono)">
    <svg width="${w}" height="${h}" style="position:absolute;inset:0">
      ${[0.25, 0.5, 0.75, 1].map((f) => `<circle cx="${cx}" cy="${cy}" r="${r * f}" fill="none" stroke="rgba(232,228,218,.12)"/>`).join("")}
      <circle cx="${cx}" cy="${cy}" r="${horizonR}" fill="none" stroke="#FF9500" stroke-opacity=".7"/>
      <line x1="${cx - r}" y1="${cy}" x2="${cx + r}" y2="${cy}" stroke="rgba(232,228,218,.12)"/><line x1="${cx}" y1="${cy - r}" x2="${cx}" y2="${cy + r}" stroke="rgba(232,228,218,.12)"/>
      <polyline points="${pts.join(" ")}" fill="none" stroke="${line}" stroke-width="1.2"/>
      <circle cx="${rx}" cy="${ry}" r="3" fill="#FF9500"/><circle cx="${tx}" cy="${ty}" r="3" fill="#FF9500"/>
      <circle cx="${sx}" cy="${sy}" r="6" fill="#FBC96F"/><circle cx="${sx}" cy="${sy}" r="12" fill="none" stroke="#FBC96F" stroke-opacity=".5"/>
    </svg>
    ${[
      ["N", cx, cy - r - 14],
      ["E", cx + r + 12, cy],
      ["S", cx, cy + r + 14],
      ["W", cx - r - 12, cy],
    ]
      .map(
        ([t, x, y]) =>
          `<div style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);font-size:9px;letter-spacing:.2em;color:rgba(232,228,218,.5)">${t}</div>`,
      )
      .join("")}
    <div style="position:absolute;left:${rx + 8}px;top:${ry - 4}px;font-size:7.5px;letter-spacing:.14em;color:#FF9500">SUNRISE ${clock(c.sunrise)}</div>
    <div style="position:absolute;left:${tx - 92}px;top:${ty - 4}px;font-size:7.5px;letter-spacing:.14em;color:#FF9500">SUNSET ${clock(c.sunset)}</div>
    <div style="position:absolute;left:${w * 0.07}px;top:${h * 0.05}px;right:${w * 0.07}px;display:flex;justify-content:space-between;font-size:8.5px;letter-spacing:.2em;color:rgba(232,228,218,.55)"><span>HT/01 — SUN PATH</span><span>45.76N 4.84E · 2026-09-30</span></div>
    <div style="position:absolute;left:${w * 0.07}px;top:${h * 0.6}px;font:400 ${w * 0.15}px/1 var(--display);color:#E8E4DA">${reading.display}<span style="font-style:italic;font-size:${w * 0.07}px;color:rgba(232,228,218,.6)"> ${reading.label}</span></div>
    <div style="position:absolute;left:${w * 0.07}px;top:${h * 0.6 + w * 0.17}px;font-size:9px;letter-spacing:.18em;color:rgba(232,228,218,.55)">FLIPSIDE&ensp;${flipside.text.toUpperCase()}&emsp;CLOCK&ensp;${clock(new Date(now))}</div>
    <div style="position:absolute;right:${-w * 0.08}px;top:${h * 0.7}px;transform:rotate(-8deg)">${phone(weekScreen({ date: DATE, now, top: at(DATE, 13, 10), look: "dark" }), w * 0.5)}</div>
  </div>`;
}

/** Horizon: one line across the middle of every frame. The phone sets
    below it as the sun does, and one word says where the day is. */
function horizon(w: number, h: number) {
  const now = +c.sunset - 10 * MINUTE;
  const sky = skyFor(new Date(now), { x: 0.5, y: 0.25 });
  const { reading } = readingsAt(new Date(now));
  return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
    <div style="position:absolute;left:0;top:0;width:${w}px;height:${h * 0.5}px;overflow:hidden">${skyHTML(sky, { width: w, height: h * 0.5, grain: 1 })}</div>
    <div style="position:absolute;left:0;top:${h * 0.5}px;width:${w}px;height:${h * 0.5}px;background:#14121A"></div>
    <div style="position:absolute;left:${w * 0.07}px;top:${h * 0.07}px;font:500 9px var(--mono);letter-spacing:.2em;color:rgba(20,18,16,.6)">${clock(new Date(now))} · LYON</div>
    <div style="position:absolute;left:${w * 0.06}px;top:${h * 0.14}px;font:italic 400 ${w * 0.3}px/0.9 var(--display);color:#141210;letter-spacing:-.02em">${reading.label}.</div>
    <div style="position:absolute;left:${w * 0.07}px;top:${h * 0.14 + w * 0.3}px;font:400 ${w * 0.034}px/1.45 var(--sf);color:rgba(20,18,16,.7);max-width:${w * 0.7}px">${reading.display} until the sun meets the horizon. Your calendar knows.</div>
    <div style="position:absolute;left:${w * 0.18}px;top:${h * 0.42}px;width:${w * 0.64}px;height:${h * 0.58}px;overflow:hidden">${phone(dayScreen({ date: DATE, now, top: at(DATE, 17, 15) }), w * 0.64, { shadow: false })}</div>
    <div style="position:absolute;left:0;top:${h * 0.5}px;width:${w}px;height:${h * 0.5}px;background:linear-gradient(180deg, rgba(20,18,26,.92), #14121A 30%)"></div>
    <div style="position:absolute;left:0;top:${h * 0.5 - 0.5}px;width:${w}px;height:1px;background:rgba(255,220,180,.8);box-shadow:0 0 24px 4px rgba(255,190,140,.35)"></div>
    <div style="position:absolute;left:${w * 0.07}px;bottom:${h * 0.08}px;right:${w * 0.07}px;font:400 ${w * 0.075}px/1.05 var(--display);color:#F3EDE4">Days that end where <i>the light does.</i></div>
  </div>`;
}

export function directionSamples(
  dir: string,
  w: number,
  h: number,
  scale: number,
): Frame[] {
  return [
    {
      file: `${dir}/instrument`,
      width: w,
      height: h,
      scale,
      html: () => instrument(w, h),
    },
    {
      file: `${dir}/horizon`,
      width: w,
      height: h,
      scale,
      html: () => horizon(w, h),
    },
  ];
}
