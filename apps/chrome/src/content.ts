/**
 * Horizon Time as Google Calendar's hours: in the day and week views, the
 * column of hours left of the grid reads Horizon Time, each line with its
 * clock time beneath in smaller type, as the iOS calendar's gutter does
 * (`GutterLabel` there). Calendar's own hour labels are covered, not
 * removed: the column is drawn over them on Calendar's own background.
 *
 * Calendar's markup is undocumented and its class names are generated, so
 * this leans on as little of it as it can, and on nothing it can't check:
 *
 * - `[role="main"]`, the view, and inside it the day columns, the
 *   `[role="gridcell"]`s with a `data-datekey` naming their date. The timed
 *   grid's columns are each a whole day of hours tall, which tells them apart
 *   from the all-day row's and the month view's, which carry the same marks.
 * - The nearest ancestor of a column that scrolls, which is the part of the
 *   grid in view. Calendar's hour labels are whatever lies in it left of the
 *   first column, which is what the column covers.
 *
 * Where Calendar's labels are narrower than the column's two-line labels
 * need, room is made by padding the outermost element holding the grid, and
 * kept only if the day columns then moved over by exactly the extra width,
 * their headers moved with them, and nothing spilled out to the right.
 * Where padding can't make room, nothing is changed and nothing is drawn.
 *
 * The column is drawn outside Calendar's tree, fixed to the viewport over
 * the grid in view, so Calendar's own rendering never removes or moves it,
 * and it follows the grid's scrolling as it happens. It covers only the
 * timed grid's height, leaving the corner above it, where Calendar keeps the
 * all-day row's controls, as it was.
 */
import {
  ABBREVIATIONS,
  decodeDateKey,
  gutterDay,
  shownLines,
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

/** The least width the column takes, for `10:00 PR` over `10:52 PM`. */
const WIDTH = 64;
/** Labels nearer than this to the one above give way (`shownLines`): a
    label's two lines and a little more, so neighbours never touch. */
const MINIMUM_SPACING = 28;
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

/** How wide Calendar's hours are: the grid in view, left of its first day. */
function hoursWidth(grid: Grid) {
  const scroller = grid.scroller.getBoundingClientRect();
  return (
    grid.columns[0].getBoundingClientRect().left -
    (scroller.left + grid.scroller.clientLeft)
  );
}

// MARK: Room

/** The element padded to make room, by how much, and its padding before. */
let padding: {
  holder: HTMLElement;
  before: number;
  extra: number;
  inline: { value: string; priority: string };
} | null = null;

function givePaddingBack() {
  if (!padding) return;
  const { holder, inline } = padding;
  if (inline.value)
    holder.style.setProperty("padding-left", inline.value, inline.priority);
  else holder.style.removeProperty("padding-left");
  padding = null;
}

/** Whether padding is still where it was made, as Calendar may have redrawn
    the holder, replaced it, or reset its style since. */
const paddingHolds = (grid: Grid) =>
  padding !== null &&
  padding.holder.isConnected &&
  padding.holder.contains(grid.columns[0]) &&
  Math.abs(
    parseFloat(getComputedStyle(padding.holder).paddingLeft) -
      (padding.before + padding.extra),
  ) <= SLACK;

/**
 * Makes sure the column has room over Calendar's hours, padding the
 * outermost element holding the grid where they're too narrow: from the view
 * down to the column's parent, the first that moves the first column right by
 * the extra width, the column headers by as much, and keeps the last column
 * ending where the view does.
 */
function makeRoom(grid: Grid): boolean {
  if (padding ? paddingHolds(grid) : hoursWidth(grid) >= WIDTH - SLACK)
    return true;
  givePaddingBack();
  const extra = Math.ceil(WIDTH - hoursWidth(grid));
  if (extra <= 0) return true;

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
    const existing = parseFloat(getComputedStyle(holder).paddingLeft) || 0;
    holder.style.setProperty(
      "padding-left",
      `${existing + extra}px`,
      "important",
    );
    padding = { holder, before: existing, extra, inline };

    const moved = first.getBoundingClientRect().left - before;
    const headerMoved =
      header && headerBefore !== undefined
        ? header.getBoundingClientRect().left - headerBefore
        : moved;
    const mainRight = grid.main.getBoundingClientRect().right;
    if (
      Math.abs(moved - extra) <= SLACK &&
      Math.abs(headerMoved - moved) <= SLACK &&
      last.getBoundingClientRect().right <= mainRight + SLACK
    )
      return true;
    givePaddingBack();
  }
  return false;
}

// MARK: Drawing

interface View {
  root: HTMLElement;
  lines: HTMLElement;
  setPlace: HTMLButtonElement;
}

let view: View | null = null;

function ensureView(): View {
  if (view?.root.isConnected) return view;
  const root = document.createElement("div");
  root.id = ROOT_ID;
  const lines = document.createElement("div");
  lines.className = "htz-lines";
  const setPlace = document.createElement("button");
  setPlace.className = "htz-set-place";
  setPlace.textContent = "Set place";
  setPlace.addEventListener("click", () =>
    chrome.runtime.sendMessage({ type: "open-options" } satisfies Message),
  );
  root.append(lines, setPlace);
  document.body.append(root);
  view = { root, lines, setPlace };
  drawnKey = "";
  return view;
}

let settings: Settings = DEFAULT_SETTINGS;
let grid: Grid | null = null;
/** The column the gutter reads, and the day it's drawn for. */
let column: HTMLElement | null = null;
let drawnKey = "";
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
    givePaddingBack();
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
  // Keyed, so a sync that changes nothing draws nothing: syncs follow
  // Calendar's every change, and redrawing the "Set place" button between a
  // press and its release would lose the click.
  const key = JSON.stringify([date, zone, place, grid.hourHeight]);
  if (key !== drawnKey) {
    drawnKey = key;
    v.setPlace.hidden = place !== null;
    drawLines(
      v,
      place ? gutterDay(date, zone, place) : [],
      grid.hourHeight,
      zone,
    );
  }
  position(v);
}

function drawLines(
  v: View,
  lines: GutterLine[],
  hourHeight: number,
  zone: string,
) {
  v.lines.replaceChildren();
  v.lines.style.height = `${24 * hourHeight}px`;
  const y = (line: GutterLine) => line.hours * hourHeight;
  for (const line of shownLines(lines, y, MINIMUM_SPACING)) {
    const el = document.createElement("div");
    el.className = line.crossing ? "htz-line htz-crossing" : "htz-line";
    el.style.top = `${y(line)}px`;
    const primary = document.createElement("div");
    primary.className = "htz-primary";
    primary.textContent = line.text;
    if (line.label) {
      const label = document.createElement("span");
      label.className = "htz-label";
      label.textContent = ABBREVIATIONS[line.label];
      primary.append(" ", label);
    }
    const clock = document.createElement("div");
    clock.className = "htz-clock";
    clock.textContent = clockTime(line.instant, zone);
    el.append(primary, clock);
    v.lines.append(el);
  }
}

/** The first colour behind `el` that isn't see-through, for covering
    Calendar's hours with what they were drawn on. */
function backgroundBehind(el: HTMLElement): string {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const colour = getComputedStyle(node).backgroundColor;
    if (!/^(transparent|rgba\(.*,\s*0\))$/.test(colour)) return colour;
  }
  return "white";
}

/** Lays the column over Calendar's hours in view and lines it up with the
    grid as it scrolls: reads layout, then writes it, so it costs one. */
function position(v: View) {
  if (!grid || !column) return;
  const first = grid.columns[0].getBoundingClientRect();
  const visible = grid.scroller.getBoundingClientRect();
  const day = column.getBoundingClientRect();
  const width = Math.max(hoursWidth(grid), WIDTH);
  // The grid in view, clipped to the viewport: where the lines are seen.
  const top = Math.max(visible.top, 0);
  const bottom = Math.min(visible.bottom, window.innerHeight);

  Object.assign(v.root.style, {
    left: `${first.left - width}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${Math.max(0, bottom - top)}px`,
    fontFamily: getComputedStyle(grid.main).fontFamily,
    color: getComputedStyle(grid.main).color,
    backgroundColor: backgroundBehind(grid.columns[0]),
  });
  v.lines.style.transform = `translateY(${day.top - top}px)`;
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
  // Once a minute, so the gutter moves on to the new today at midnight.
  setInterval(queueSync, 60_000);
  queueSync();
}

void start();
