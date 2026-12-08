/**
 * Horizon Time down the left of Google Calendar's day and week views, as a
 * second column of hours beside Calendar's own, the way Calendar shows a
 * secondary time zone.
 *
 * Calendar's markup is undocumented and its class names are generated, so
 * this leans on as little of it as it can, and on nothing it can't check:
 *
 * - `[role="main"]`, the view, and inside it the day columns, the
 *   `[role="gridcell"]`s with a `data-datekey` naming their date. The timed
 *   grid's columns are each a whole day of hours tall, which tells them apart
 *   from the all-day row's and the month view's, which carry the same marks.
 * - The nearest ancestor of a column that scrolls, which is the part of the
 *   grid in view.
 *
 * Room for the column is made by padding the outermost element that holds
 * the grid, and kept only if the day columns then moved over by exactly that
 * much, their headers moved with them, and nothing spilled out to the right.
 * Where Calendar lays things out so that padding can't make room, nothing is
 * changed and nothing is drawn, rather than drawing over Calendar's hours.
 *
 * The column itself is drawn outside Calendar's tree, fixed to the viewport
 * over the room it made, so Calendar's own rendering never removes or moves
 * it, and it follows the grid's scrolling as it happens.
 */
import { horizonFlipside, horizonTime } from "@horizon-time/core";
import {
  ABBREVIATIONS,
  decodeDateKey,
  gutterDay,
  shownLines,
  type GutterDay,
  type GutterLine,
} from "./gutter.ts";
import {
  DEFAULT_SETTINGS,
  onSettingsChanged,
  readSettings,
  type Message,
  type Settings,
} from "./settings.ts";
import {
  browserTimeZone,
  clockTime,
  isValidTimeZone,
  sameDate,
  wallClock,
} from "./zoned.ts";

/** The room the column takes, in CSS pixels. */
const WIDTH = 64;
/** Labels nearer than this to the one above give way (`shownLines`). */
const MINIMUM_SPACING = 16;
/** Columns any shorter an hour can't be a day of Calendar's hours. */
const LEAST_HOUR_HEIGHT = 12;
/** How far apart two edges can be and still count as the same, in pixels. */
const SLACK = 1;
const ROOT_ID = "horizon-time-gutter";

interface Grid {
  main: HTMLElement;
  /** The timed grid's day columns, left to right. */
  columns: HTMLElement[];
  /** The part of the grid that scrolls, or the view where nothing does. */
  scroller: HTMLElement;
  hourHeight: number;
}

function findGrid(): Grid | null {
  const main = document.querySelector<HTMLElement>('[role="main"]');
  if (!main) return null;
  const cells = [
    ...main.querySelectorAll<HTMLElement>('[role="gridcell"][data-datekey]'),
  ].filter((cell) => decodeDateKey(cell.getAttribute("data-datekey")));
  if (cells.length === 0) return null;

  const rects = new Map(cells.map((c) => [c, c.getBoundingClientRect()]));
  const tallest = cells.reduce((a, b) =>
    rects.get(b)!.height > rects.get(a)!.height ? b : a,
  );
  const { height, top } = rects.get(tallest)!;
  if (height < 24 * LEAST_HOUR_HEIGHT) return null;
  const columns = cells
    .filter((c) => {
      const r = rects.get(c)!;
      return (
        Math.abs(r.height - height) <= SLACK && Math.abs(r.top - top) <= SLACK
      );
    })
    .sort((a, b) => rects.get(a)!.left - rects.get(b)!.left);

  return {
    main,
    columns,
    scroller: scrollingAncestor(tallest, main) ?? main,
    hourHeight: height / 24,
  };
}

function scrollingAncestor(from: HTMLElement, stop: HTMLElement) {
  for (let el = from.parentElement; el; el = el.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) return el;
    if (el === stop) return null;
  }
  return null;
}

// MARK: Room

/** The element padded to make room, and what its padding was before. */
let room: {
  holder: HTMLElement;
  padding: number;
  inline: { value: string; priority: string };
} | null = null;

function padTo(holder: HTMLElement, padding: number) {
  holder.style.setProperty("padding-left", `${padding + WIDTH}px`, "important");
}

function giveBackRoom() {
  if (!room) return;
  const { holder, inline } = room;
  if (inline.value)
    holder.style.setProperty("padding-left", inline.value, inline.priority);
  else holder.style.removeProperty("padding-left");
  room = null;
}

/** Whether room is still made where it was, as Calendar may have redrawn
    the holder, replaced it, or reset its style since. */
const roomHolds = (grid: Grid) =>
  room !== null &&
  room.holder.isConnected &&
  room.holder.contains(grid.columns[0]) &&
  Math.abs(
    parseFloat(getComputedStyle(room.holder).paddingLeft) -
      (room.padding + WIDTH),
  ) <= SLACK;

/**
 * Pads the outermost element holding the grid that makes room cleanly, from
 * the view down to the column's parent. Clean means the first column moved
 * right by the room's width, the column headers by as much, and the last
 * column still ends where the view does.
 */
function makeRoom(grid: Grid): boolean {
  if (roomHolds(grid)) return true;
  giveBackRoom();

  const first = grid.columns[0];
  const last = grid.columns.at(-1)!;
  const header = grid.main.querySelector<HTMLElement>('[role="columnheader"]');
  const chain: HTMLElement[] = [];
  for (let el = first.parentElement; el; el = el.parentElement) {
    chain.unshift(el);
    if (el === grid.main) break;
  }

  for (const holder of chain) {
    const before = first.getBoundingClientRect().left;
    const headerBefore = header?.getBoundingClientRect().left;
    const inline = {
      value: holder.style.getPropertyValue("padding-left"),
      priority: holder.style.getPropertyPriority("padding-left"),
    };
    const padding = parseFloat(getComputedStyle(holder).paddingLeft) || 0;
    padTo(holder, padding);
    room = { holder, padding, inline };

    const moved = first.getBoundingClientRect().left - before;
    const headerMoved =
      header && headerBefore !== undefined
        ? header.getBoundingClientRect().left - headerBefore
        : moved;
    const mainRight = grid.main.getBoundingClientRect().right;
    if (
      Math.abs(moved - WIDTH) <= SLACK &&
      Math.abs(headerMoved - moved) <= SLACK &&
      last.getBoundingClientRect().right <= mainRight + SLACK
    )
      return true;
    giveBackRoom();
  }
  return false;
}

// MARK: Drawing

interface View {
  root: HTMLElement;
  head: HTMLElement;
  title: HTMLElement;
  reading: HTMLElement;
  frame: HTMLElement;
  lines: HTMLElement;
}

let view: View | null = null;

function ensureView(): View {
  if (view?.root.isConnected) return view;
  const make = (className: string, parent?: HTMLElement) => {
    const el = document.createElement("div");
    el.className = className;
    parent?.append(el);
    return el;
  };
  const root = make("htz-root");
  root.id = ROOT_ID;
  const head = make("htz-head", root);
  const title = make("htz-title", head);
  title.textContent = "Horizon";
  const reading = make("htz-reading", head);
  const frame = make("htz-frame", root);
  const lines = make("htz-lines", frame);
  document.body.append(root);
  view = { root, head, title, reading, frame, lines };
  drawnKey = drawnReading = "";
  return view;
}

let settings: Settings = DEFAULT_SETTINGS;
let grid: Grid | null = null;
/** The column the gutter reads, and the day it's drawn for. */
let column: HTMLElement | null = null;
let drawnKey = "";
let tick: ReturnType<typeof setTimeout> | undefined;
/** Calendar's view changes size without the window doing so when its side
    panel opens or closes. */
const resizes = new ResizeObserver(() => queueSync());
let watched: HTMLElement | null = null;

const timeZone = () =>
  settings.timeZone && isValidTimeZone(settings.timeZone)
    ? settings.timeZone
    : browserTimeZone();

/** Finds the grid again and redraws what changed, at most once a frame. */
let syncQueued = false;
function queueSync() {
  if (syncQueued) return;
  syncQueued = true;
  requestAnimationFrame(() => {
    syncQueued = false;
    sync();
  });
}

function sync() {
  grid = findGrid();
  if (!grid || !makeRoom(grid)) {
    grid = null;
    giveBackRoom();
    if (view) view.root.hidden = true;
    return;
  }
  const v = ensureView();
  v.root.hidden = false;
  if (watched !== grid.main) {
    if (watched) resizes.unobserve(watched);
    resizes.observe((watched = grid.main));
  }

  // In a week, the gutter reads today where today is shown, else the first
  // day: the iOS calendar's week does the same.
  const zone = timeZone();
  const today = wallClock(Date.now(), zone).date;
  column =
    grid.columns.find((c) =>
      sameDate(decodeDateKey(c.getAttribute("data-datekey"))!, today),
    ) ?? grid.columns[0];
  const date = decodeDateKey(column.getAttribute("data-datekey"))!;

  const { place } = settings;
  const key = JSON.stringify([date, zone, place, grid.hourHeight]);
  if (key !== drawnKey) {
    drawnKey = key;
    const day = place ? gutterDay(date, zone, place) : null;
    drawLines(v, day, grid.hourHeight, zone);
    const name = new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(Date.UTC(date.year, date.month - 1, date.day));
    v.lines.title = !day
      ? ""
      : day.isComplete
        ? `Horizon Time on ${name}`
        : `Horizon Time on ${name}, part of which the sun doesn't rise or set through`;
  }
  drawReading(v);
  position(v);
}

function drawLines(
  v: View,
  day: GutterDay | null,
  hourHeight: number,
  zone: string,
) {
  v.lines.replaceChildren();
  v.lines.style.height = `${24 * hourHeight}px`;
  if (!day) return;
  const y = (line: GutterLine) => line.hours * hourHeight;
  for (const line of shownLines(day.lines, y, MINIMUM_SPACING)) {
    const el = document.createElement("div");
    el.className = line.crossing ? "htz-line htz-crossing" : "htz-line";
    el.style.top = `${y(line)}px`;
    el.textContent = line.text;
    if (line.label) {
      const label = document.createElement("span");
      label.className = "htz-label";
      label.textContent = ABBREVIATIONS[line.label];
      el.append(" ", label);
    }
    el.title = `${line.description} · ${clockTime(line.instant, zone)}`;
    v.lines.append(el);
  }
}

/** What the head last showed, so a sync that changes nothing draws nothing:
    syncs follow Calendar's every change, and redrawing the "Set place"
    button between a press and its release would lose the click. */
let drawnReading = "";

/** The reading now, in the head, kept current until the next change. */
function drawReading(v: View) {
  const { place } = settings;
  const now = new Date();
  const reading = place && horizonTime(now, place);
  const flipside = place && horizonFlipside(now, place);
  const key = JSON.stringify([place, reading?.label, reading?.display]);
  if (key === drawnReading) return;
  drawnReading = key;
  clearTimeout(tick);

  if (!place) {
    const button = document.createElement("button");
    button.className = "htz-set-place";
    button.textContent = "Set place";
    button.addEventListener("click", () =>
      chrome.runtime.sendMessage({ type: "open-options" } satisfies Message),
    );
    v.reading.replaceChildren(button);
    v.head.title = "Choose where Horizon Time is read for";
    return;
  }
  if (!reading) {
    v.reading.textContent = "No crossing";
    v.head.title =
      "The sun doesn't rise and set here today, so there's no Horizon Time to read.";
    tick = setTimeout(queueSync, 60_000);
    return;
  }
  const label = document.createElement("span");
  label.className = "htz-label";
  label.textContent = ABBREVIATIONS[reading.label];
  v.reading.replaceChildren(reading.display, " ", label);
  v.head.title = [
    `${reading.display} ${reading.label}`,
    flipside && `(${flipside.display} ${flipside.label})`,
  ]
    .filter(Boolean)
    .join(" ");
  // Sync again when the reading changes, which also catches the day turning
  // over, where the gutter moves on to the new today.
  tick = setTimeout(
    queueSync,
    Math.max(1000, reading.changesAt.getTime() - Date.now()),
  );
}

/** Lays the column over the room made for it and lines it up with the grid
    as it scrolls: reads layout, then writes it, so it costs one layout. */
function position(v: View) {
  if (!grid || !room || !column) return;
  const holder = room.holder.getBoundingClientRect();
  const holderStyle = getComputedStyle(room.holder);
  const visible = grid.scroller.getBoundingClientRect();
  const day = column.getBoundingClientRect();
  const left =
    holder.left + (parseFloat(holderStyle.borderLeftWidth) || 0) + room.padding;
  const top = Math.max(holder.top, 0);
  const bottom = Math.min(holder.bottom, window.innerHeight);
  // The grid in view, clipped to the viewport: where the lines are seen.
  const windowTop = Math.max(visible.top, top);
  const windowBottom = Math.min(visible.bottom, bottom);

  Object.assign(v.root.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${WIDTH}px`,
    height: `${Math.max(0, bottom - top)}px`,
    fontFamily: holderStyle.fontFamily,
    color: getComputedStyle(grid.main).color,
  });
  v.head.style.height = `${Math.max(0, windowTop - top)}px`;
  Object.assign(v.frame.style, {
    top: `${windowTop - top}px`,
    height: `${Math.max(0, windowBottom - windowTop)}px`,
  });
  v.lines.style.transform = `translateY(${day.top - windowTop}px)`;
}

function onScroll() {
  if (view && grid) position(view);
}

// MARK: Start

async function start() {
  settings = await readSettings();
  onSettingsChanged((next) => {
    settings = next;
    drawnKey = "";
    queueSync();
  });

  new MutationObserver((records) => {
    // Its own drawing is no reason to look again.
    if (records.every((r) => view?.root.contains(r.target))) return;
    queueSync();
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-datekey", "role"],
  });
  document.addEventListener("scroll", onScroll, {
    capture: true,
    passive: true,
  });
  window.addEventListener("resize", queueSync, { passive: true });
  queueSync();
}

void start();
