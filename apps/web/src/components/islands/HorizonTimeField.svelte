<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";
  import { HORIZON_LABELS, type HorizonLabel } from "@horizon-time/core";

  /* A Horizon Time reading as one field, drawn and driven like the browser's
     own `<input type="time">` that sits beside it. Hours and minutes are
     segments that take typed digits and arrow keys, following the WAI-ARIA
     spinbutton pattern; they are real inputs, so a phone brings up its number
     pad for them. The label is a native select, so it opens the platform's
     own list, and takes the select's own letter type-ahead. */

  type Reading = { hours: number; minutes: number; label: HorizonLabel };
  type NumberPart = "hours" | "minutes";
  type Part = NumberPart | "label";

  let {
    value,
    disabled = false,
    labelledby,
    onchange,
  }: {
    /** The reading shown, or null to show the field's blank placeholders.
        A blank field still takes input, as a native one does: the parts not
        yet given are filled from `BLANK`. */
    value: Reading | null;
    disabled?: boolean;
    /** The id of the element that names the field as a whole. */
    labelledby: string;
    onchange: (value: Reading) => void;
  } = $props();

  const NUMBER_PARTS: NumberPart[] = ["hours", "minutes"];
  const PARTS: Part[] = [...NUMBER_PARTS, "label"];
  const NAMES: Record<Part, string> = {
    hours: "Hours",
    minutes: "Minutes",
    label: "Direction",
  };
  const MAX: Record<NumberPart, number> = { hours: 23, minutes: 59 };
  /** What a blank field's untouched parts become once one part is given. */
  const BLANK: Reading = { hours: 0, minutes: 0, label: HORIZON_LABELS[0] };
  /** How long a pause ends a run of typed digits, as in a native field. */
  const TYPEAHEAD_MS = 1000;

  const pad = (n: number) => String(n).padStart(2, "0");
  const wrap = (n: number, max: number) =>
    ((n % (max + 1)) + max + 1) % (max + 1);

  const set = (patch: Partial<Reading>) =>
    onchange({ ...(value ?? BLANK), ...patch });

  /** Steps a part, wrapping at its ends. A blank part lands on its first
      value going up and its last going down, as a native field's does. */
  const step = (part: NumberPart, delta: number) =>
    set({
      [part]: value
        ? wrap(value[part] + delta, MAX[part])
        : delta > 0
          ? 0
          : MAX[part],
    });

  const segments: Partial<Record<Part, HTMLElement>> = {};
  const focusPart = (part: Part | undefined) => part && segments[part]?.focus();
  const neighbour = (part: Part, by: 1 | -1) => PARTS[PARTS.indexOf(part) + by];

  /* What has been typed into the focused segment so far: digits build a
     number until it can't grow without passing the part's maximum, then focus
     moves on. A pause starts the run over. */
  let typed = "";
  let typedAt = 0;

  /** Takes one digit into a part, and says whether the part is now full. */
  function typeDigit(part: NumberPart, digit: string): boolean {
    const now = Date.now();
    typed = now - typedAt > TYPEAHEAD_MS ? digit : typed + digit;
    typedAt = now;
    if (Number(typed) > MAX[part]) typed = digit;
    set({ [part]: Number(typed) });
    const full = typed.length === 2 || Number(typed) * 10 > MAX[part];
    if (full) typed = "";
    return full;
  }

  /* Text arrives through `beforeinput` rather than `keydown`, since a
     phone's keypad reports its keys there and not as key events. The edit
     itself is always cancelled: the segment draws the value it is given,
     never what was typed over it. A separator moves on, so `2:05` can be
     typed as written, and pasting `2:05 tilset` fills the whole field. */
  function onbeforeinput(e: InputEvent, part: NumberPart) {
    e.preventDefault();
    if (disabled) return;
    if (e.inputType.startsWith("delete")) {
      typed = "";
      set({ [part]: 0 });
      return;
    }
    if (!e.inputType.startsWith("insert")) return;
    const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
    let at: Part = part;
    for (let i = 0; i < text.length && at !== "label"; i++) {
      const char = text[i];
      if (/\d/.test(char)) {
        if (typeDigit(at, char)) at = neighbour(at, 1);
      } else if (/[:.\s]/.test(char)) {
        typed = "";
        at = neighbour(at, 1);
      } else if (/[a-z]/i.test(char)) {
        at = "label";
      }
    }
    if (at === "label") {
      const rest = text
        .replace(/^[^a-z]*/i, "")
        .trim()
        .toLowerCase();
      const label = rest && HORIZON_LABELS.find((l) => l.startsWith(rest));
      if (label) set({ label });
    }
    if (at !== part) focusPart(at);
  }

  function onkeydown(e: KeyboardEvent, part: NumberPart) {
    if (disabled || e.metaKey || e.ctrlKey || e.altKey) return;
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
        set({ [part]: 0 });
        break;
      case "End":
        set({ [part]: MAX[part] });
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

  const segment =
    "rounded-sm px-0.5 outline-none focus:bg-gray-200 dark:focus:bg-gray-700";
</script>

<div
  class="flex field cursor-text items-center"
  role="group"
  aria-labelledby={labelledby}
  aria-disabled={disabled || undefined}
  onpointerdown={(e) => {
    if (disabled) return;
    // A press on the field's padding lands on its first segment, as a
    // native field's does.
    if (e.target === e.currentTarget) {
      e.preventDefault();
      focusPart("hours");
    }
  }}
>
  {#each NUMBER_PARTS as part, i (part)}
    {#if i > 0}
      <span aria-hidden="true">:</span>
    {/if}
    <input
      bind:this={segments[part]}
      class="{segment} w-[calc(2ch+0.25rem)] bg-transparent text-center caret-transparent select-none"
      type="text"
      inputmode="numeric"
      autocomplete="off"
      role="spinbutton"
      aria-label={NAMES[part]}
      aria-valuemin={0}
      aria-valuemax={MAX[part]}
      aria-valuenow={value ? value[part] : undefined}
      {disabled}
      value={value ? pad(value[part]) : "--"}
      onfocus={() => (typed = "")}
      onbeforeinput={(e) => onbeforeinput(e, part)}
      onkeydown={(e) => onkeydown(e, part)}
    />
  {/each}

  <!-- The select fills the rest of the field, so a press anywhere right of
       the minutes opens it. -->
  <span class="relative ml-1 flex min-w-0 flex-1 items-center">
    <select
      bind:this={segments.label}
      class="{segment} w-full cursor-pointer appearance-none bg-transparent pr-5"
      aria-label={NAMES.label}
      {disabled}
      value={value?.label ?? ""}
      onchange={(e) => set({ label: e.currentTarget.value as HorizonLabel })}
      onkeydown={(e) => {
        if (e.key !== "ArrowLeft") return;
        e.preventDefault();
        focusPart("minutes");
      }}
    >
      {#if !value}
        <option value="" disabled hidden>--</option>
      {/if}
      {#each HORIZON_LABELS as option (option)}
        <option value={option}>{option}</option>
      {/each}
    </select>
    <ChevronDown
      size={14}
      class="pointer-events-none absolute right-0"
      aria-hidden="true"
    />
  </span>
</div>
