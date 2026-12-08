/**
 * A stand-in for Google Calendar's day and week views, for the end-to-end
 * test: none of Calendar's look, only the parts of its markup the content
 * script reads, which is all it may assume.
 *
 * - `[role="main"]` holding the view, with `[role="columnheader"]`s over the
 *   columns.
 * - An all-day row of short `[role="gridcell"][data-datekey]`s, which the
 *   script must not take for the timed grid.
 * - The timed grid: a column of Calendar's own hour labels, then a
 *   `[role="gridcell"][data-datekey]` for each day, a whole day of hours tall,
 *   inside an element that scrolls. They sit in a `[role="row"]` whose first
 *   child is Calendar's hour lines: an `aria-hidden` strip of 24 rows, each
 *   ruling its hour across every column with an `::after`, as Calendar
 *   draws them.
 *
 * - Calendar's now line: a red rule a couple of pixels tall across the
 *   column of today, at the time now, both in `nowZone`, Calendar's own
 *   zone. `nowZone: null` draws none, as a week without today has none.
 * - `theme: "dark"` draws it all on Calendar's dark background.
 * - `chips`: events in the grid, each a `[data-eventid]` holding what
 *   Calendar's does (`event-ids.ts`), at its clock time in `nowZone`, with
 *   its title and its times written as Calendar writes them (`1:15 –
 *   3:15pm`), and a description for screen readers that isn't shown.
 *   Clicking one opens a `[role="dialog"]` popover, as Calendar's does, and
 *   clicking anywhere else closes it.
 *
 * `layout` varies how the view is laid out, to check the script finds where
 * it can make room rather than assuming one element: `flow` puts the grid in
 * the view's own flow, so padding the view makes room; `absolute` fills the
 * view with an absolutely positioned layer, which padding the view doesn't
 * move, so room has to be made in the layer instead. `month` is a month view,
 * where nothing should be drawn. `gutter` is how wide Calendar's hours are.
 */
export const HOUR_HEIGHT = 48;
/** Calendar's hours are about this wide, narrower than the column wants. */
export const GOOGLE_GUTTER = 56;

const dateKey = ({ year, month, day }) =>
  String(((year - 1970) << 9) | (month << 5) | day);

/** A range of clock times as Calendar writes it on a chip: `1:15 –
    3:15pm`, the meridiem only where it changes or ends the range. */
function clockRange(from, to) {
  const part = (hours, meridiem) => {
    const h = Math.floor(hours + 1e-9);
    const m = Math.round((hours - h) * 60);
    const half = h % 24 < 12 ? "am" : "pm";
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${meridiem ? half : ""}`;
  };
  const sameHalf = from % 24 < 12 === to % 24 < 12;
  return `${part(from, !sameHalf)} – ${part(to, true)}`;
}

const hourLabel = (hour) =>
  hour === 0 ? "" : `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;

/** Today and the hours past its midnight in `zone`, now. */
function clockIn(zone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(Date.now())
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)]),
  );
  return {
    date: { year: parts.year, month: parts.month, day: parts.day },
    hours: parts.hour + parts.minute / 60 + parts.second / 3600,
  };
}

export function mockCalendar({
  dates,
  layout = "flow",
  gutter = GOOGLE_GUTTER,
  nowZone = "Europe/Paris",
  theme = "light",
  chips = [],
}) {
  const chipsOn = (date) =>
    chips
      .filter(
        (c) =>
          c.date.year === date.year &&
          c.date.month === date.month &&
          c.date.day === date.day,
      )
      .map(
        (c) =>
          `<div class="event" data-eventid="${c.eventId}" style="top:${c.from * HOUR_HEIGHT}px;height:${(c.to - c.from) * HOUR_HEIGHT}px"><div class="sr-only">${clockRange(c.from, c.to)}, ${c.title}</div><div>${c.title}</div><div class="time">${clockRange(c.from, c.to)}</div></div>`,
      )
      .join("");
  const now = nowZone && clockIn(nowZone);
  const nowLine = (date) =>
    now &&
    date.year === now.date.year &&
    date.month === now.date.month &&
    date.day === now.date.day
      ? `<div class="now" style="top:${now.hours * HOUR_HEIGHT - 1}px"></div>`
      : "";
  if (layout === "month") {
    const cells = dates
      .map(
        (date) =>
          `<div role="gridcell" data-datekey="${dateKey(date)}" class="month-cell">${date.day}</div>`,
      )
      .join("");
    return page(
      `<div role="main" class="main"><div class="month">${cells}</div></div>`,
      gutter,
      theme,
    );
  }

  const heads = dates
    .map(
      (date) =>
        `<div role="columnheader" class="head">${new Date(Date.UTC(date.year, date.month - 1, date.day)).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${date.day}</div>`,
    )
    .join("");
  const allDay = dates
    .map(
      (date) =>
        `<div role="gridcell" data-datekey="${dateKey(date)}" class="all-day"></div>`,
    )
    .join("");
  const hours = Array.from(
    { length: 24 },
    (_, hour) =>
      `<div class="hour" style="top:${hour * HOUR_HEIGHT}px">${hourLabel(hour)}</div>`,
  ).join("");
  // Calendar's hour lines, as it draws them: a row per hour in a hidden
  // strip ahead of the columns, each ruling its hour with an `::after` drawn
  // across them all.
  const hourLines = "<div></div>".repeat(24);
  const columns = dates
    .map(
      (date) =>
        `<div role="gridcell" data-datekey="${dateKey(date)}" class="day">${nowLine(date)}${chipsOn(date)}</div>`,
    )
    .join("");

  const view = `
    <div class="row heads"><div class="spacer"></div>${heads}</div>
    <div class="row"><div class="spacer"></div>${allDay}</div>
    <div class="scroller" data-test="scroller">
      <div role="row" class="row grid">
        <div aria-hidden="true" class="hour-lines">${hourLines}</div>
        <div class="gutter" data-test="google-gutter">${hours}</div>
        ${columns}
      </div>
    </div>`;
  return page(
    layout === "absolute"
      ? `<div role="main" class="main" style="position:relative"><div class="layer">${view}</div></div>`
      : `<div role="main" class="main">${view}</div>`,
    gutter,
    theme,
  );
}

const page = (main, gutter, theme = "light") => `<!doctype html>
<html><head><meta charset="utf-8"><title>Calendar (mock)</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; height: 100vh; display: flex; flex-direction: column;
         font-family: Arial, sans-serif; color: #3c4043; background: #fff; }
  .bar { height: 64px; flex: none; border-bottom: 1px solid #dadce0;
         display: flex; align-items: center; padding: 0 24px; font-size: 22px; }
  .body { flex: 1; display: flex; min-height: 0; }
  nav { width: 240px; flex: none; padding: 16px 24px; font-size: 13px; color: #70757a; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .layer { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .row { display: flex; flex: none; }
  .spacer, .gutter { width: ${gutter}px; flex: none; }
  .heads { height: 72px; align-items: flex-end; }
  .head { flex: 1; min-width: 0; text-align: center; font-size: 12px;
          padding-bottom: 8px; border-left: 1px solid #dadce0; }
  .all-day { flex: 1; height: 24px; border-left: 1px solid #dadce0;
             border-bottom: 1px solid #dadce0; }
  .scroller { flex: 1; overflow-y: auto; min-height: 0; }
  .gutter { position: relative; height: ${24 * HOUR_HEIGHT}px; }
  .hour { position: absolute; right: 8px; transform: translateY(-50%);
          font-size: 10px; color: #70757a; }
  .day { flex: 1; min-width: 0; height: ${24 * HOUR_HEIGHT}px; position: relative;
         border-left: 1px solid #dadce0; }
  .grid { position: relative; }
  .hour-lines { position: absolute; inset: 0; pointer-events: none; }
  .hour-lines > div { height: ${HOUR_HEIGHT}px; }
  .hour-lines > div::after { content: ""; position: absolute; left: 0; right: 0;
         transform: translateY(${HOUR_HEIGHT - 1}px); border-bottom: 1px solid #dadce0; }
  .month { display: grid; grid-template-columns: repeat(7, 1fr); flex: 1; }
  .now { position: absolute; left: 0; right: 0; height: 2px; background: #ea4335; }
  .event { position: absolute; left: 2px; right: 8px; border-radius: 4px;
           background: #039be5; color: #fff; font-size: 12px; padding: 2px 6px;
           box-sizing: border-box; overflow: hidden; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden;
           clip: rect(0 0 0 0); white-space: nowrap; }
  body.dark { color: #e3e3e3; background: #1f1f1f; }
  body.dark .day, body.dark .head, body.dark .all-day { border-color: #444746; }
  body.dark .hour-lines > div::after { border-color: #444746; }
  .month-cell { border: 1px solid #dadce0; padding: 4px; font-size: 12px; height: 120px; }
</style></head>
<body class="${theme}">
  <header role="banner" class="bar">Calendar</header>
  <div class="body"><nav>My calendars</nav>${main}</div>
  <script>
    document.addEventListener("click", (event) => {
      document.querySelector(".popover")?.remove();
      const chip = event.target.closest("[data-eventid]");
      if (!chip) return;
      const box = chip.getBoundingClientRect();
      const popover = document.createElement("div");
      popover.setAttribute("role", "dialog");
      popover.className = "popover";
      popover.textContent = chip.textContent;
      popover.style.cssText =
        "position:fixed;width:320px;height:140px;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,.3);padding:16px;z-index:5;" +
        "left:" + Math.max(8, box.left - 330) + "px;top:" + Math.max(8, box.top) + "px";
      document.body.append(popover);
    });
  </script>
</body></html>`;
