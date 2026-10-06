<script lang="ts">
  // Ported from the React demo. A 5s delay sits between the click and the state
  // update, which is what lets the two update styles visibly disagree.
  //
  // The React original relied on a stale closure: "Global +1" ran
  // `setValue(value + 1)` capturing `value` at click time, while "Internal +1"
  // ran `setValue(prev => prev + 1)` reading the latest. Svelte reads live
  // state, so to reproduce React's behavior we explicitly snapshot `value` at
  // click for the "global" button and read it live for the "internal" one.
  let value = $state(0);
  let remaining = $state(0);
  let winding = $state(false);
  let intervalRef: ReturnType<typeof setInterval> | null = null;

  const radius = 26;
  const circumference = 2 * Math.PI * radius;

  function delay(fn: () => void) {
    setTimeout(fn, 5000);
  }

  function startCountdown() {
    if (intervalRef) clearInterval(intervalRef);
    winding = false;
    remaining = 5;
    requestAnimationFrame(() => requestAnimationFrame(() => (winding = true)));
    intervalRef = setInterval(() => {
      if (remaining <= 1) {
        if (intervalRef) clearInterval(intervalRef);
        remaining = 0;
      } else {
        remaining -= 1;
      }
    }, 1000);
  }

  function globalIncrement() {
    startCountdown();
    const snapshot = value; // captured now → stale, like React's closure
    delay(() => (value = snapshot + 1));
  }

  function internalIncrement() {
    startCountdown();
    delay(() => (value = value + 1)); // read live at execution time
  }

  $effect(() => () => {
    if (intervalRef) clearInterval(intervalRef);
  });
</script>

<div
  class="my-6 flex items-center justify-between gap-4 rounded-lg border border-gray-200 bg-gray-50 p-6 dark:border-gray-800 dark:bg-gray-900"
>
  <div class="flex flex-col items-start gap-4">
    <button
      onclick={globalIncrement}
      class="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
    >
      Global +1
    </button>

    <button
      onclick={internalIncrement}
      class="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
    >
      Internal +1
    </button>

    <b class="text-lg">value = {value}</b>
  </div>

  <div class="relative h-16 w-16 shrink-0">
    <svg class="h-full w-full -rotate-90" viewBox="0 0 64 64">
      <circle
        cx="32"
        cy="32"
        r={radius}
        fill="none"
        stroke-width="5"
        class="stroke-gray-200 dark:stroke-gray-800"
      />
      <circle
        cx="32"
        cy="32"
        r={radius}
        fill="none"
        stroke-width="5"
        stroke-linecap="round"
        class={`stroke-gray-500 dark:stroke-gray-400 ${winding ? "transition-[stroke-dashoffset] duration-[5000ms] ease-linear" : ""}`}
        stroke-dasharray={circumference}
        stroke-dashoffset={winding ? circumference : 0}
      />
    </svg>
    <span
      class="absolute inset-0 flex items-center justify-center text-sm font-medium text-gray-600 tabular-nums dark:text-gray-400"
    >
      {remaining > 0 ? `${remaining}s` : ""}
    </span>
  </div>
</div>
