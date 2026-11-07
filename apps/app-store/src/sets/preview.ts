/**
 * The App Preview: one day in thirty seconds. The sky runs from before
 * dawn round to the next sunrise, and the app on the phone keeps the same
 * moment as the sky behind it: its line for now walks down the day, the
 * reading above it counts up from sunrise and turns at midday, then the
 * week, the Lock Screen through the night, and the morning again.
 *
 * 886 × 1920 at 30 frames a second, which every Dynamic Island and Face ID
 * iPhone class takes. It opens on the words rather than the phone, but the
 * phone is in by the fifth second, where App Store Connect takes the poster
 * frame from.
 */
import type { Frame } from "../frame.ts";
import {
  DATE,
  HOUR,
  MINUTE,
  addDays,
  at,
  clock,
  cycleOn,
  dateParts,
  readingsAt,
} from "../model.ts";
import { dayScreen, lockScreen, weekScreen } from "../ios.ts";
import { skyFor, skyHTML } from "../sky.ts";
import { headline, ink, mark, phone } from "../compose.ts";

const c = cycleOn(DATE);
const NEXT = addDays(DATE, 1);
const nextRise = +c.nextSunrise;

/** Film seconds to the moment of the day they show. */
const KEYS: [number, number][] = [
  [0, at(DATE, 6, 25)],
  [4, +c.sunrise + 4 * MINUTE],
  [15, +c.sunset - 45 * MINUTE],
  [20, +c.sunset + 50 * MINUTE],
  [25, at(NEXT, 3, 30)],
  [29, nextRise + 6 * MINUTE],
  [30, nextRise + 8 * MINUTE],
];

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** How far `t` is through [a, b], eased. */
const through = (t: number, a: number, b: number) =>
  smooth(clamp01((t - a) / (b - a)));

function momentAt(t: number) {
  const i = Math.max(0, KEYS.findIndex(([s]) => s > t) - 1);
  const [s0, m0] = KEYS[i];
  const [s1, m1] = KEYS[Math.min(i + 1, KEYS.length - 1)];
  const f = s1 === s0 ? 0 : (t - s0) / (s1 - s0);
  // Each stretch eases into the next, so the day's pace changes without a
  // jolt between scenes.
  const eased = 0.65 * f + 0.35 * smooth(f);
  return Math.round(m0 + (m1 - m0) * eased);
}

interface Line {
  from: number;
  to: number;
  text: string;
}

/** The film second that shows `moment`. */
function secondOf(moment: number) {
  let lo = 0;
  let hi = 30;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (momentAt(mid) < moment) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Up on screen a little before midday, so the count is seen to turn. */
const MIDDAY = secondOf((+c.sunrise + +c.sunset) / 2 - 50 * MINUTE);

const LINES: Line[] = [
  { from: 0.3, to: 2.4, text: "Most calendars start the day *at midnight.*" },
  { from: 2.4, to: 6.8, text: "This one starts it *at sunrise.*" },
  { from: 6.8, to: MIDDAY, text: "Every hour, counted from *the horizon.*" },
  { from: MIDDAY, to: 15, text: "At midday, the count *turns.*" },
  { from: 15, to: 20, text: "Each day, shaded by *its own light.*" },
  { from: 20, to: 25.2, text: "How long *until sunrise,* at a glance." },
];

const W = 443;
const H = 960;

function frame(t: number) {
  const now = momentAt(t);
  const sky = skyFor(new Date(now), { x: 0.5, y: 0.22 });
  const colors = ink(sky);
  const { reading, flipside } = readingsAt(new Date(now));

  // The words: each fades in and out over half a second, held between.
  const words = LINES.map((line) => {
    const opacity = Math.min(
      through(t, line.from, line.from + 0.5),
      1 - through(t, line.to - 0.45, line.to),
    );
    if (opacity <= 0) return "";
    const lift = (1 - through(t, line.from, line.from + 0.7)) * 10;
    // Before the phone arrives the words stand alone, larger and lower.
    const alone = t < 4.2;
    return `<div style="position:absolute;left:${W * 0.08}px;right:${W * 0.08}px;top:${alone ? H * 0.38 : H * 0.085}px;opacity:${opacity};transform:translateY(${lift}px)">${headline(line.text, alone ? W * 0.12 : W * 0.083, colors.text)}</div>`;
  });

  // The phone rises in at four seconds and sinks away for the last.
  const rise = through(t, 3.5, 4.7);
  const sink = through(t, 25.0, 26.4);
  const phoneTop = H * 0.4 + (1 - rise) * H * 0.7 + sink * H * 0.7;
  let screen = "";
  if (rise > 0 && sink < 1) {
    // The page follows now, holding it a third of the way down the
    // timeline: the film's time-lapse, not the app's own scrolling.
    const top = now - 2.2 * HOUR;
    const day = dayScreen({ date: DATE, now, top });
    const week = weekScreen({ date: DATE, now, top: now - 4.5 * HOUR });
    const lock = lockScreen(now, { drift: t * 6, twinkle: t });
    const toWeek = through(t, 14.7, 15.4);
    const toLock = through(t, 19.7, 20.4);
    screen = `<div style="position:relative;width:440px;height:956px;background:#000">
      <div style="position:absolute;inset:0;opacity:${1 - toWeek}">${toWeek < 1 ? day : ""}</div>
      <div style="position:absolute;inset:0;opacity:${toWeek * (1 - toLock)}">${toWeek > 0 && toLock < 1 ? week : ""}</div>
      <div style="position:absolute;inset:0;opacity:${toLock}">${toLock > 0 ? lock : ""}</div>
    </div>`;
  }

  // The reading itself, large, while the phone is up.
  const readingOpacity = Math.min(
    through(t, 4.1, 4.8),
    1 - through(t, 24.6, 25.3),
  );
  const readingBlock =
    readingOpacity > 0
      ? `<div style="position:absolute;left:${W * 0.08}px;right:${W * 0.08}px;top:${H * 0.235}px;opacity:${readingOpacity};display:flex;align-items:baseline;justify-content:space-between;font-feature-settings:'tnum'">
          <div style="font:400 ${W * 0.2}px/1 var(--display);color:${colors.text};letter-spacing:-.01em">${reading.display}<span style="font-style:italic;font-size:${W * 0.085}px;color:${colors.soft}"> ${reading.label}</span></div>
        </div>
        <div style="position:absolute;left:${W * 0.08}px;top:${H * 0.235 + W * 0.215}px;opacity:${readingOpacity};font:500 ${W * 0.024}px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:${colors.faint}">${flipside.text}</div>`
      : "";

  // The end: the mark and the name, as the sun comes up again.
  const end = through(t, 26.2, 27.4);
  const endCard =
    end > 0
      ? `<div style="position:absolute;left:0;right:0;top:${H * 0.34}px;opacity:${end};transform:translateY(${(1 - end) * 12}px);display:flex;flex-direction:column;align-items:center;text-align:center;gap:${H * 0.022}px">
          ${mark(W * 0.17)}
          <div style="font:400 ${W * 0.1}px/1.05 var(--display);color:${colors.text}">Horizon Time<br><i>&amp; Calendar</i></div>
          <div style="font:400 ${W * 0.038}px/1.4 var(--sf);color:${colors.soft}">Your days, sunrise to sunrise.</div>
        </div>`
      : "";

  return `<div style="position:relative;width:${W}px;height:${H}px;overflow:hidden">
    ${skyHTML(sky, { width: W, height: H, grain: 1, drift: t * 6, twinkle: t })}
    <div style="position:absolute;left:${W * 0.08}px;right:${W * 0.08}px;top:${H * 0.04}px;display:flex;justify-content:space-between;font:500 ${W * 0.022}px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:${colors.soft}">
      <span>${clock(new Date(now))}<span style="color:${colors.faint}">&nbsp;&nbsp;Lyon</span></span><span style="color:${colors.faint}">${dateParts(new Date(now)).day} ${dateParts(new Date(now)).month.slice(0, 3)}</span>
    </div>
    ${words.join("")}
    ${readingBlock}
    ${screen ? `<div style="position:absolute;left:${(W - W * 0.8) / 2}px;top:${phoneTop}px">${phone(screen, W * 0.8)}</div>` : ""}
    ${endCard}
  </div>`;
}

export const previewFrames = (dir: string): Frame[] => [
  {
    file: `${dir}/app-preview`,
    width: W,
    height: H,
    scale: 2,
    duration: 30,
    html: frame,
  },
  // Stills from it, to check a moment without encoding the whole film,
  // and the poster frame App Store Connect shows before it plays.
  {
    file: `${dir}/poster-5s`,
    width: W,
    height: H,
    scale: 2,
    html: () => frame(5),
  },
  ...[1.5, 9, 12, 17, 22.5, 28.5].map((s) => ({
    file: `${dir}/stills/${String(s).replace(".", "_")}s`,
    width: W,
    height: H,
    scale: 1,
    html: () => frame(s),
  })),
];
