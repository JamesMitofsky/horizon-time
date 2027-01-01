/**
 * Wide pieces: the whole day as one strip, its sky changing from left to
 * right as the gallery's does from one screenshot to the next, with the
 * sun's path across it. For App Store Connect's creative assets (a 21:9
 * product page header, a 3:2 search card), an in-app event card, or a
 * press and social banner.
 */
import { getPosition } from "suncalc";
import type { Frame } from "../frame.ts";
import { DATE, MINUTE, PLACE, clock, cycleOn } from "../model.ts";
import { skyFor, skyHTML } from "../sky.ts";
import { ink, mark } from "../compose.ts";

const c = cycleOn(DATE);
const START = +c.sunrise - 70 * MINUTE;
const SPAN = +c.nextSunrise + 40 * MINUTE - START;

/** The sky ten minutes after sunset, wide, with the day's path across it
    from the morning's sunrise to the next, and the sun just under the
    horizon on its way down. */
function strip(w: number, h: number, title: boolean) {
  const now = +c.sunset + 10 * MINUTE;
  const sky = skyFor(new Date(now), { x: 0.5, y: 0.6 });
  const colors = ink(sky);
  const s = w / 1920;
  const top = h * 0.2;
  const height = h * 0.5;
  const alt = (t: number) =>
    getPosition(new Date(t), PLACE.latitude, PLACE.longitude).altitude;
  let min = Infinity;
  let max = -Infinity;
  for (let t = START; t <= START + SPAN; t += 10 * MINUTE) {
    min = Math.min(min, alt(t));
    max = Math.max(max, alt(t));
  }
  const x = (t: number) => w * 0.06 + ((t - START) / SPAN) * w * 0.88;
  const y = (a: number) => top + ((max - a) / (max - min)) * height;
  const pts: string[] = [];
  for (let t = START; t <= START + SPAN; t += 4 * MINUTE)
    pts.push(`${x(t).toFixed(1)},${y(alt(t)).toFixed(1)}`);
  const label = (t: number, name: string) =>
    `<div style="position:absolute;left:${x(t)}px;top:${y(0) - 58 * s}px;transform:translateX(-50%);text-align:center;font:500 ${13 * s}px/1.5 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:${colors.soft}">${name}<br><span style="color:${colors.faint}">${clock(new Date(t))}</span></div>
     <div style="position:absolute;left:${x(t)}px;top:${y(0) - 18 * s}px;width:1px;height:${18 * s}px;background:${colors.faint}"></div>`;
  const [sx, sy] = [x(now), y(alt(now))];
  return `<div style="position:relative;width:${w}px;height:${h}px;overflow:hidden">
    ${skyHTML(sky, { width: w, height: h, grain: 2 * s, clouds: false })}
    <div style="position:absolute;left:0;top:${y(0)}px;width:${w}px;height:1px;background:${colors.hair}"></div>
    <svg width="${w}" height="${h}" style="position:absolute;inset:0"><polyline points="${pts.join(" ")}" fill="none" stroke="${colors.soft}" stroke-width="${1.6 * s}" stroke-linecap="round"/></svg>
    ${label(+c.sunrise, "Sunrise")}${label(+c.sunset, "Sunset")}${label(+c.nextSunrise, "Sunrise")}
    <div style="position:absolute;left:${sx - 9 * s}px;top:${sy - 9 * s}px;width:${18 * s}px;height:${18 * s}px;border-radius:50%;border:${2 * s}px solid ${colors.text}"></div>
    ${
      title
        ? `<div style="position:absolute;left:${w * 0.06}px;bottom:${h * 0.1}px;display:flex;align-items:center;gap:${24 * s}px;white-space:nowrap">
            ${mark(72 * s)}
            <div style="font:400 ${76 * s}px/1 var(--display);color:${colors.text}">Horizon Time <i>&amp; Calendar</i></div>
          </div>
          <div style="position:absolute;right:${w * 0.06}px;bottom:${h * 0.1 + 14 * s}px;font:400 ${26 * s}px/1 var(--sf);color:${colors.soft}">Your days, sunrise to sunrise.</div>`
        : ""
    }
  </div>`;
}

export const bannerFrames = (dir: string): Frame[] => [
  // Creative assets (iOS 27): the product page header, 21:9, and the
  // search card, 3:2. Left free of type, since the App Store sets its own.
  {
    file: `${dir}/header-21x9`,
    width: 1920,
    height: 823,
    scale: 2,
    html: () => strip(1920, 823, false),
  },
  {
    file: `${dir}/search-3x2`,
    width: 1920,
    height: 1280,
    scale: 1,
    html: () => strip(1920, 1280, false),
  },
  // In-app event card, 16:9, and a press and social banner with the name.
  {
    file: `${dir}/event-card-16x9`,
    width: 1920,
    height: 1080,
    scale: 1,
    html: () => strip(1920, 1080, false),
  },
  {
    file: `${dir}/banner-with-name`,
    width: 1920,
    height: 1080,
    scale: 1,
    html: () => strip(1920, 1080, true),
  },
];
