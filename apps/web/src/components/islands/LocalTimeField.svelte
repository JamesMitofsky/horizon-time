<script lang="ts">
  import {
    digitTyper,
    pad2,
    segmentClass,
    wrapWithin,
  } from "@/lib/time-segments";

  /* A wall-clock time as one field, in place of the browser's own `<input
     type="time">`, into which Firefox (from 153) draws a clock button that
     no CSS reaches. Drawn and driven like the Horizon Time field beside it
     (HorizonTimeField): hours and minutes are segments that take typed
     digits and arrow keys, and are real inputs, so a phone brings up its
     number pad for them. The clock is read as the reader's locale reads it,
     as the native field did: in twelve hours with a segment for AM or PM,
     in that order or the other, or in twenty-four. */

  let {
    value,
    labelledby,
    onchange,
  }: {
    /** The time shown, as `HH:MM`, or empty to show blank placeholders. A
        blank field still takes input, as a native one does: the parts not
        yet given are filled from midnight. */
    value: string;
    /** The ids of the elements that name the field as a whole. */
    labelledby: string;
    /** A time typed in, as `HH:MM`. */
    onchange: (time: string) => void;
  } = $props();

  type NumberPart = "hours" | "minutes";
  type Part = NumberPart | "period";

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
  /* `h24` (1–24) is all but unused, and read here as `h23`. */
  const hourCycle =
    new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions()
      .hourCycle ?? "h23";
  const twelve = hourCycle === "h12" || hourCycle === "h11";

  /** The time as this locale writes it, broken into its parts. */
  const partsAt = (hour: number) =>
    new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      hourCycle: twelve ? hourCycle : "h23",
    }).formatToParts(new Date(2000, 0, 1, hour));

  /** The locale's names for the two halves of the day: `AM`, `PM`. */
  const periodName = (hour: number, fallback: string) =>
    partsAt(hour).find((p) => p.type === "dayPeriod")?.value ?? fallback;
  const PERIODS: [am: string, pm: string] = [
    periodName(0, "AM"),
    periodName(12, "PM"),
  ];
  /** Whether the locale writes the half of the day first: `오후 10:42`. */
  const periodFirst = (() => {
    const parts = partsAt(12).map((p) => p.type);
    return parts.indexOf("dayPeriod") < parts.indexOf("hour");
  })();
  const PARTS: Part[] = twelve
    ? periodFirst
      ? ["period", "hours", "minutes"]
      : ["hours", "minutes", "period"]
    : ["hours", "minutes"];

  /** The range the hours segment shows: 1–12, 0–11 or 0–23. */
  const HOURS =
    hourCycle === "h12"
      ? { min: 1, max: 12 }
      : hourCycle === "h11"
        ? { min: 0, max: 11 }
        : { min: 0, max: 23 };
  const RANGE: Record<NumberPart, { min: number; max: number }> = {
    hours: HOURS,
    minutes: { min: 0, max: 59 },
  };
  const NAMES: Record<Part, string> = {
    hours: "Hours",
    minutes: "Minutes",
    period: "AM or PM",
  };

  /** The time as the segments show it: the hour on the locale's clock and
      which half of the day it falls in. */
  type Shown = { hours: number; minutes: number; pm: boolean };

  const shown = $derived.by((): Shown | null => {
    const match = /^(\d{2}):(\d{2})/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    return {
      hours:
        hourCycle === "h12"
          ? hours % 12 || 12
          : hourCycle === "h11"
            ? hours % 12
            : hours,
      minutes: Number(match[2]),
      pm: hours >= 12,
    };
  });

  /** A change to one or more segments, handed on as `HH:MM`. */
  function set(patch: Partial<Shown>) {
    const next = {
      ...(shown ?? { hours: HOURS.min === 1 ? 12 : 0, minutes: 0, pm: false }),
      ...patch,
    };
    const hours = twelve ? (next.hours % 12) + (next.pm ? 12 : 0) : next.hours;
    onchange(`${pad2(hours)}:${pad2(next.minutes)}`);
  }

  /** Steps a part, wrapping at its ends, and on a twelve-hour clock
      keeping to the half of the day it is in, as a native field does. A
      blank part lands on its first value going up and its last going
      down. */
  function step(part: NumberPart, delta: number) {
    const { min, max } = RANGE[part];
    set({
      [part]: shown
        ? wrapWithin(shown[part] + delta, min, max)
        : delta > 0
          ? min
          : max,
    });
  }

  const segments = $state<Partial<Record<Part, HTMLElement>>>({});
  const focusPart = (part: Part | undefined) => part && segments[part]?.focus();
  const neighbour = (part: Part, by: 1 | -1) => PARTS[PARTS.indexOf(part) + by];

  const typer = digitTyper();

  /** The half of the day named at the start of `text`, and how much of it
      the name takes: the whole of one of the locale's names, as pasted, or
      a letter that only one of them starts with, as typed. A letter both
      start with (Korean's 오전 and 오후) switches to the other half. The
      English `a` and `p` are understood in any locale. */
  function periodAt(text: string): { pm: boolean; length: number } | null {
    const lower = text.toLowerCase();
    const whole = PERIODS.findIndex((p) => lower.startsWith(p.toLowerCase()));
    if (whole >= 0)
      return { pm: whole === 1, length: PERIODS[whole === 1 ? 1 : 0].length };
    const c = lower.charAt(0);
    if (!c) return null;
    const starting = PERIODS.filter((p) => p.toLowerCase().startsWith(c));
    const [only] = starting;
    if (only !== undefined && starting.length === 1)
      return { pm: PERIODS.indexOf(only) === 1, length: 1 };
    if (starting.length === 2) return { pm: !(shown?.pm ?? true), length: 1 };
    if (c === "a" || c === "p") return { pm: c === "p", length: 1 };
    return null;
  }

  /* Text arrives through `beforeinput` rather than `keydown`, since a
     phone's keypad reports its keys there and not as key events. The edit
     itself is always cancelled: the segment draws the value it is given,
     never what was typed over it. A separator moves on, so `9:05` can be
     typed as written, and pasting `9:05 PM` fills the whole field. */
  function onbeforeinput(e: InputEvent, part: Part) {
    e.preventDefault();
    if (e.inputType.startsWith("delete")) {
      typer.reset();
      if (part !== "period") set({ [part]: RANGE[part].min });
      return;
    }
    if (!e.inputType.startsWith("insert")) return;
    const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
    let at: Part | undefined = part;
    for (let i = 0; i < text.length && at; i++) {
      const char = text.charAt(i);
      if (/\d/.test(char)) {
        if (at === "period") at = neighbour(at, 1);
        if (!at || at === "period") continue;
        const { value: typed, full } = typer.type(char, RANGE[at].max);
        // The digits typed are the hour on the locale's own clock, so a
        // `0` on a 1–12 clock is the twelve it shows for midnight.
        set({ [at]: at === "hours" && typed < HOURS.min ? 12 : typed });
        if (full) {
          at = neighbour(at, 1);
          if (at) typer.advanced(at);
        }
      } else if (/[:.\s]/.test(char)) {
        typer.reset();
        if (at !== "period" && typer.separatorMoves(at)) at = neighbour(at, 1);
      } else if (twelve) {
        const period = periodAt(text.slice(i));
        if (period) {
          set({ pm: period.pm });
          at = "period";
          i += period.length - 1;
        }
      }
    }
    if (at && at !== part) focusPart(at);
  }

  function onkeydown(e: KeyboardEvent, part: Part) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (part === "period") {
      switch (e.key) {
        case "ArrowUp":
        case "ArrowDown":
          set({ pm: !(shown?.pm ?? true) });
          break;
        case "ArrowLeft":
          focusPart(neighbour(part, -1));
          break;
        case "ArrowRight":
          focusPart(neighbour(part, 1));
          break;
        default:
          return;
      }
      e.preventDefault();
      return;
    }
    const { min, max } = RANGE[part];
    switch (e.key) {
      case "ArrowUp":
        step(part, 1);
        break;
      case "ArrowDown":
        step(part, -1);
        break;
      case "PageUp":
        step(part, 10);
        break;
      case "PageDown":
        step(part, -10);
        break;
      case "Home":
        set({ [part]: min });
        break;
      case "End":
        set({ [part]: max });
        break;
      case "ArrowLeft":
        focusPart(neighbour(part, -1));
        break;
      case "ArrowRight":
        focusPart(neighbour(part, 1));
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  const segment = `${segmentClass} bg-transparent text-center caret-transparent select-none`;
  /** Wide enough for the longer of the locale's two names for a half day. */
  const periodWidth = `calc(${Math.max(...PERIODS.map((p) => p.length)) + 0.5}ch + 0.25rem)`;
</script>

<div
  class="flex field cursor-text items-center"
  role="group"
  aria-labelledby={labelledby}
  onpointerdown={(e) => {
    // A press on the field's padding lands on its first segment, as a
    // native field's does.
    if (e.target === e.currentTarget) {
      e.preventDefault();
      focusPart(PARTS[0]);
    }
  }}
>
  {#each PARTS as part, i (part)}
    {#if part === "minutes"}
      <span aria-hidden="true">:</span>
    {:else if i > 0}
      <span class="w-1" aria-hidden="true"></span>
    {/if}
    {#if part === "period"}
      <input
        bind:this={segments.period}
        class={segment}
        style:width={periodWidth}
        type="text"
        autocomplete="off"
        role="spinbutton"
        aria-label={NAMES.period}
        aria-valuetext={shown ? PERIODS[shown.pm ? 1 : 0] : undefined}
        value={shown ? PERIODS[shown.pm ? 1 : 0] : "--"}
        onfocus={typer.reset}
        onbeforeinput={(e) => onbeforeinput(e, "period")}
        onkeydown={(e) => onkeydown(e, "period")}
      />
    {:else}
      <input
        bind:this={segments[part]}
        class="{segment} w-[calc(2ch+0.25rem)]"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        role="spinbutton"
        aria-label={NAMES[part]}
        aria-valuemin={RANGE[part].min}
        aria-valuemax={RANGE[part].max}
        aria-valuenow={shown ? shown[part] : undefined}
        value={shown ? pad2(shown[part]) : "--"}
        onfocus={typer.reset}
        onbeforeinput={(e) => onbeforeinput(e, part)}
        onkeydown={(e) => onkeydown(e, part)}
      />
    {/if}
  {/each}
</div>
