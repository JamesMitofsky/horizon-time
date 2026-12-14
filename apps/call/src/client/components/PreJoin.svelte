<script lang="ts" module>
  import type { JoinGrant } from "../api.ts";
  import type { DeviceChoice } from "../media.ts";

  export interface Joined {
    grant: JoinGrant;
    guestName: string | null;
    local: { mic: MediaStreamTrack | null; camera: MediaStreamTrack | null };
    choice: DeviceChoice;
  }
</script>

<script lang="ts">
  // The pre-join screen (C-1): a camera preview, a mic level meter, a
  // speaker test and device pickers. Join stays disabled until a device is
  // granted or the user chooses to join without one.
  import {
    ApiError,
    fetchMe,
    fetchToken,
    refusalText,
    roomStatus,
    type Me,
    type RoomStatus,
  } from "../api.ts";
  import {
    canPickSpeaker,
    getCamera,
    getMic,
    levelMeter,
    listDevices,
    loadChoice,
    playTestTone,
    saveChoice,
    type Devices,
  } from "../media.ts";
  import { Mic, MicOff, Video, VideoOff, Volume2 } from "@lucide/svelte";
  import DevicePicker from "./DevicePicker.svelte";
  import PageColumn from "./PageColumn.svelte";

  type Access = "pending" | "granted" | "denied";

  let { slug, onJoin }: { slug: string; onJoin: (j: Joined) => void } =
    $props();

  let me = $state.raw<Me | null>(null);
  let status = $state.raw<RoomStatus | "missing" | null>(null);
  let name = $state(localStorage.getItem("call.name") ?? "");
  let choice = $state.raw<DeviceChoice>(loadChoice());
  let devices = $state.raw<Devices>({ cameras: [], mics: [], speakers: [] });
  let camera = $state.raw<MediaStreamTrack | null>(null);
  let mic = $state.raw<MediaStreamTrack | null>(null);
  let cameraAccess = $state<Access>("pending");
  let micAccess = $state<Access>("pending");
  let cameraOn = $state(true);
  let micOn = $state(true);
  let withoutDevices = $state(false);
  let level = $state(0);
  let error = $state<string | null>(null);
  let joining = $state(false);
  let video = $state<HTMLVideoElement>();
  // Tracks the call has taken over. Every other track this screen opened is
  // stopped when it goes, including one granted while joining.
  const handedOff = new Set<MediaStreamTrack>();

  // Each device reopens when its own choice changes, not the others'.
  const cameraId = $derived(choice.camera);
  const micId = $derived(choice.mic);

  $effect(() => {
    let current = true;
    void fetchMe().then((m) => current && (me = m));
    roomStatus(slug).then(
      (s) => current && (status = s),
      (e) =>
        current &&
        (status = e instanceof ApiError && e.status === 404 ? "missing" : null),
    );
    return () => (current = false);
  });

  /** Opens a device, and stops it when its choice changes or the screen
   * goes, unless the call has taken it. */
  function open(
    get: (id?: string) => Promise<MediaStreamTrack>,
    id: string,
    onTrack: (t: MediaStreamTrack | null) => void,
    onAccess: (access: Access) => void,
  ) {
    let track: MediaStreamTrack | null = null;
    let cancelled = false;
    onAccess("pending");
    get(id || undefined).then(
      (t) => {
        if (cancelled) return t.stop();
        track = t;
        onTrack(t);
        onAccess("granted");
        void listDevices().then((d) => (devices = d));
      },
      () => {
        if (!cancelled) onAccess("denied");
      },
    );
    return () => {
      cancelled = true;
      if (track && !handedOff.has(track)) track.stop();
      onTrack(null);
    };
  }

  $effect(() => {
    if (!cameraOn) return;
    return open(
      getCamera,
      cameraId,
      (t) => (camera = t),
      (a) => (cameraAccess = a),
    );
  });

  $effect(() =>
    open(
      getMic,
      micId,
      (t) => (mic = t),
      (a) => (micAccess = a),
    ),
  );

  $effect(() => {
    if (video) video.srcObject = camera ? new MediaStream([camera]) : null;
  });

  $effect(() => {
    if (!mic) return;
    const meter = levelMeter(mic);
    let frame = requestAnimationFrame(function tick() {
      level = meter.level();
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      meter.close();
    };
  });

  function pick(patch: Partial<DeviceChoice>) {
    choice = { ...choice, ...patch };
    saveChoice(choice);
  }

  const granted = $derived(
    cameraAccess === "granted" || micAccess === "granted",
  );
  // Devices open one after the other, and each can wait on its own prompt.
  // Joining before both have settled would silently leave one behind.
  const waitingFor = $derived(
    cameraOn && cameraAccess === "pending"
      ? "camera"
      : micAccess === "pending"
        ? "microphone"
        : null,
  );
  const needsName = $derived(me !== null && me.user === null);
  const refusal = $derived(
    status === "missing"
      ? "not-found"
      : status && !status.isHost
        ? status.full
          ? "full"
          : status.locked
            ? "locked"
            : null
        : null,
  );
  const blocked = $derived(
    cameraAccess === "denied" && micAccess === "denied"
      ? "Camera and microphone are"
      : cameraAccess === "denied"
        ? "The camera is"
        : micAccess === "denied"
          ? "The microphone is"
          : null,
  );

  async function join() {
    error = null;
    joining = true;
    try {
      if (needsName) localStorage.setItem("call.name", name);
      const grant = await fetchToken(slug, needsName ? name : null);
      // A muted mic is still published, so unmuting is instant (F-1).
      const sendMic = !withoutDevices ? mic : null;
      if (sendMic) sendMic.enabled = micOn;
      const sendCamera = cameraOn && !withoutDevices ? camera : null;
      for (const track of [sendMic, sendCamera])
        if (track) handedOff.add(track);
      onJoin({
        grant,
        guestName: needsName ? name : null,
        local: { mic: sendMic, camera: sendCamera },
        choice,
      });
    } catch (e) {
      error =
        e instanceof ApiError
          ? (refusalText[e.message] ?? `Couldn't join (${e.message}).`)
          : String(e);
      joining = false;
    }
  }
</script>

{#if refusal === "not-found"}
  <PageColumn heading={refusalText["not-found"] ?? "There's no call here."} />
{:else}
  <PageColumn heading="Ready to join?" wide>
    <div
      class="grid items-start gap-6 md:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)] md:gap-8"
    >
      <!-- The camera's preview, raised off the sky as the site raises a
           card over it (apps/web's HomeBaseCard.svelte). -->
      <section
        class="relative aspect-video overflow-hidden rounded-2xl bg-gray-900 shadow-[0_18px_50px_-18px_rgb(30_20_10/0.45),0_2px_6px_rgb(30_20_10/0.08)] ring-1 ring-black/5"
      >
        <video
          bind:this={video}
          autoplay
          playsinline
          muted
          class="size-full -scale-x-100 object-cover"
        ></video>
        {#if !camera}
          <div
            class="absolute inset-0 grid place-items-center text-sm text-white/70"
          >
            {cameraAccess === "denied"
              ? "Camera blocked"
              : cameraOn
                ? "Starting camera…"
                : "Camera off"}
          </div>
        {/if}
        <div
          class="absolute inset-x-4 bottom-4 h-1.5 overflow-hidden rounded-full bg-black/40"
        >
          <div
            class="h-full rounded-full bg-emerald-400 transition-[width] duration-[60ms] ease-linear"
            style:width="{Math.round(level * 100)}%"
          ></div>
        </div>
      </section>

      <!-- The setup, on the card the site sets its planner's clock on
           (apps/web's ZoneClock.svelte). -->
      <section
        class="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white px-4 py-4 text-gray-900 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100"
      >
        {#if refusal}
          <p class="text-sm text-red-700 dark:text-red-400" role="status">
            {refusalText[refusal]}
          </p>
        {/if}
        {#if needsName}
          <label class="flex flex-col gap-1.5">
            <span
              class="text-xs font-semibold text-gray-500 dark:text-gray-400"
            >
              Your name
            </span>
            <!-- svelte-ignore a11y_autofocus -->
            <input class="field" bind:value={name} maxlength={40} autofocus />
          </label>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          <button
            class="button-secondary"
            onclick={() => (micOn = !micOn)}
            disabled={!mic}
          >
            {#if micOn}<Mic size={16} />{:else}<MicOff size={16} />{/if}
            {micOn ? "Mic on" : "Mic off"}
          </button>
          <button
            class="button-secondary"
            onclick={() => (cameraOn = !cameraOn)}
          >
            {#if cameraOn}<Video size={16} />{:else}<VideoOff size={16} />{/if}
            {cameraOn ? "Camera on" : "Camera off"}
          </button>
          <button
            class="button-secondary"
            onclick={() => void playTestTone(choice.speaker)}
          >
            <Volume2 size={16} />
            Test speaker
          </button>
        </div>
        <DevicePicker
          label="Camera"
          devices={devices.cameras}
          value={choice.camera}
          onChange={(camera) => pick({ camera })}
        />
        <DevicePicker
          label="Microphone"
          devices={devices.mics}
          value={choice.mic}
          onChange={(mic) => pick({ mic })}
        />
        {#if canPickSpeaker()}
          <DevicePicker
            label="Speaker"
            devices={devices.speakers}
            value={choice.speaker}
            onChange={(speaker) => pick({ speaker })}
          />
        {/if}
        {#if blocked}
          <p class="text-sm text-gray-500 dark:text-gray-400">
            {blocked} blocked. Allow access in the browser's site settings, or join
            without them.
          </p>
        {/if}
        {#if !granted}
          <label class="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              class="accent-gray-900 dark:accent-gray-100"
              bind:checked={withoutDevices}
            />
            Join without camera or microphone
          </label>
        {/if}
        <button
          class="button-primary w-full"
          disabled={joining ||
            (!withoutDevices && (!granted || waitingFor !== null)) ||
            (needsName && !name.trim()) ||
            !!refusal}
          onclick={() => void join()}
        >
          {joining ? "Joining…" : "Join"}
        </button>
        <!-- What the others will see of where the reader is (the place in
             the roster, protocol.ts). -->
        <p class="text-xs text-gray-500 dark:text-gray-400">
          Everyone in the call sees your rough location, from your internet
          connection, as the sky around your picture.
        </p>
        {#if granted && waitingFor}
          <p class="text-sm text-gray-500 dark:text-gray-400">
            Waiting for the {waitingFor}…
          </p>
        {/if}
        {#if error}
          <p class="text-sm text-red-700 dark:text-red-400" role="status">
            {error}
          </p>
        {/if}
      </section>
    </div>
  </PageColumn>
{/if}
