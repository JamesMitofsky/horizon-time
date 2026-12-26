<script lang="ts">
  // A device's picker on the pre-join's list, sharing the row with its
  // device's toggle at its left: a button filling the rest of the row,
  // naming the device picked, with a chevron at the row's end. Pressed, it
  // opens the devices as a glass menu under the row, as wide as it. Before
  // the browser has named any device, the row says what it picks.
  //
  // The menu is a popover, so it sits in the top layer: the row clips its
  // contents and its backdrop blur would make it the containing block of
  // anything fixed inside it, and the top layer escapes both. Light dismiss
  // (a press outside, Escape) is the browser's. Opening it doesn't scroll,
  // but the column re-centres as rows unfold beneath and the page can
  // scroll, so while it's open it follows the row frame by frame, and opens
  // above the row when there's more room there.
  import { Check, ChevronDown } from "@lucide/svelte";

  let {
    label,
    devices,
    value,
    onChange,
  }: {
    /** What's picked: the picker's name, and the row's words while there
        are no devices to list. */
    label: string;
    devices: MediaDeviceInfo[];
    value: string;
    onChange: (id: string) => void;
  } = $props();

  const id = $props.id();

  /** "System default" first, as "", then each device the browser named,
      without its own alias for the default, which "" already is. */
  const systemDefault = { id: "", name: "System default" };
  const options = $derived([
    systemDefault,
    ...devices
      .filter((d) => d.deviceId !== "default")
      .map((d) => ({
        id: d.deviceId,
        name: d.label || d.deviceId.slice(0, 8),
      })),
  ]);
  // A device picked before and since unplugged reads as the default, which
  // is what the browser falls back to.
  const picked = $derived(options.find((o) => o.id === value) ?? systemDefault);

  let root = $state<HTMLElement>();
  let trigger = $state<HTMLButtonElement>();
  let menu = $state<HTMLElement>();
  let open = $state(false);

  // Where the menu stands, in the viewport, since the top layer is fixed.
  let left = $state(0);
  let width = $state(0);
  let top = $state<number | null>(null);
  let bottom = $state<number | null>(null);
  let maxHeight = $state(0);

  const GAP = 6;
  const MARGIN = 12;

  function place() {
    if (!root) return;
    // The row, not the picker: the menu lines up with the toggle too.
    const row = (root.parentElement ?? root).getBoundingClientRect();
    const viewport = document.documentElement.clientHeight;
    const below = viewport - row.bottom - GAP - MARGIN;
    const above = row.top - GAP - MARGIN;
    const up = below < 220 && above > below;
    left = row.left;
    width = row.width;
    top = up ? null : row.bottom + GAP;
    bottom = up ? viewport - row.top + GAP : null;
    maxHeight = Math.max(up ? above : below, 120);
  }

  $effect(() => {
    if (!open) return;
    let frame = requestAnimationFrame(function follow() {
      place();
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  });

  function optionElements(): HTMLElement[] {
    return [...(menu?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  }

  function onBeforeToggle(e: ToggleEvent) {
    // Placed before it shows, so its first frame is already in place.
    if (e.newState === "open") place();
  }

  function onToggle(e: ToggleEvent) {
    open = e.newState === "open";
    if (open)
      optionElements()
        .find((o) => o.dataset.id === picked.id)
        ?.focus({ preventScroll: true });
  }

  function close() {
    menu?.hidePopover();
    trigger?.focus({ preventScroll: true });
  }

  function choose(id: string) {
    if (id !== value) onChange(id);
    close();
  }

  /** The arrows open it from the button, as a select's do. */
  function onTriggerKey(e: KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    menu?.showPopover();
  }

  /** The arrows, Home and End move through the devices; Tab closes, back
      on the button, rather than walking out of a menu still open. */
  function onMenuKey(e: KeyboardEvent) {
    const items = optionElements();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      e.key === "ArrowDown"
        ? Math.min(at + 1, last)
        : e.key === "ArrowUp"
          ? Math.max(at - 1, 0)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (e.key === "Tab") {
      e.preventDefault();
      close();
    } else if (next !== null) {
      e.preventDefault();
      items[next]?.focus({ preventScroll: true });
    }
  }
</script>

{#if devices.length}
  <span class="relative flex min-w-0 flex-1" bind:this={root}>
    <button
      bind:this={trigger}
      type="button"
      class="flex w-full min-w-0 cursor-pointer items-center pr-10 pl-4 text-left text-sm font-semibold transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none focus-visible:ring-inset dark:hover:bg-white/5"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      popovertarget="{id}-menu"
      onkeydown={onTriggerKey}
    >
      <span class="truncate">{picked.name}</span>
    </button>
    <ChevronDown
      size={16}
      class="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 opacity-60 transition-transform duration-200 {open
        ? 'rotate-180'
        : ''}"
      aria-hidden="true"
    />
  </span>

  <div
    bind:this={menu}
    id="{id}-menu"
    popover="auto"
    role="listbox"
    tabindex="-1"
    aria-label={label}
    class="inset-auto m-0 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-white/60 bg-white/85 p-1.5 text-ink opacity-0 shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_16px_40px_-12px_rgb(30_50_80/0.35)] backdrop-blur-xl transition-[opacity,translate,display,overlay] transition-discrete duration-150 ease-out open:flex open:translate-y-0 open:opacity-100 motion-reduce:transition-none dark:border-white/10 dark:bg-gray-900/85 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_16px_40px_-12px_rgb(0_0_0/0.6)] starting:open:-translate-y-1 starting:open:opacity-0"
    style:left="{left}px"
    style:width="{width}px"
    style:top={top === null ? "auto" : `${top}px`}
    style:bottom={bottom === null ? "auto" : `${bottom}px`}
    style:max-height="{maxHeight}px"
    onbeforetoggle={onBeforeToggle}
    ontoggle={onToggle}
    onkeydown={onMenuKey}
  >
    {#each options as option (option.id)}
      {@const selected = option.id === picked.id}
      <button
        type="button"
        role="option"
        aria-selected={selected}
        data-id={option.id}
        class="flex min-h-10 w-full shrink-0 cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors hover:bg-white/60 focus-visible:bg-white/60 focus-visible:outline-none aria-selected:font-semibold dark:hover:bg-white/10 dark:focus-visible:bg-white/10"
        onclick={() => choose(option.id)}
      >
        <span class="min-w-0 flex-1 truncate">{option.name}</span>
        <Check
          size={16}
          class="shrink-0 {selected ? 'opacity-70' : 'opacity-0'}"
          aria-hidden="true"
        />
      </button>
    {/each}
  </div>
{:else}
  <span class="flex flex-1 items-center pl-4 text-sm font-semibold"
    >{label}</span
  >
{/if}
