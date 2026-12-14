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
  // The pre-join screen (C-1): a camera preview, a mic level meter and
  // device pickers, with no words beyond the buttons, which say themselves
  // what's wrong: a device blocked, a call full. Nothing asks the browser
  // for a device until its button is pressed, so the page opens with no
  // permission prompt; both start off, and Join joins with whatever has been
  // turned on (the spec's "join without devices" is joining before that).
  // Join waits only for a device asked for and not yet answered.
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
  import {
    LoaderCircle,
    Mic,
    MicOff,
    Video,
    VideoOff,
    Volume2,
  } from "@lucide/svelte";
  import DevicePicker from "./DevicePicker.svelte";
  import PageColumn from "./PageColumn.svelte";

  /** "off" until the device is asked for. */
  type Access = "off" | "pending" | "granted" | "denied";

  let { slug, onJoin }: { slug: string; onJoin: (j: Joined) => void } =
    $props();

  let me = $state.raw<Me | null>(null);
  let status = $state.raw<RoomStatus | "missing" | null>(null);
  let name = $state(localStorage.getItem("call.name") ?? "");
  let choice = $state.raw<DeviceChoice>(loadChoice());
  let devices = $state.raw<Devices>({ cameras: [], mics: [], speakers: [] });
  let camera = $state.raw<MediaStreamTrack | null>(null);
  let mic = $state.raw<MediaStreamTrack | null>(null);
  let cameraAccess = $state<Access>("off");
  let micAccess = $state<Access>("off");
  /** Whether the camera is asked for; turning it off releases it. */
  let cameraOn = $state(false);
  /** Whether the mic is asked for, and once it's open, whether it's
      unmuted: muting keeps the track, so unmuting in the call is instant. */
  let micWanted = $state(false);
  let micOn = $state(true);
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

  $effect(() => {
    if (!micWanted) return;
    return open(
      getMic,
      micId,
      (t) => (mic = t),
      (a) => (micAccess = a),
    );
  });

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

  // Devices open one after the other, and each can wait on its own prompt.
  // Joining before both have settled would silently leave one behind.
  const waitingFor = $derived(
    cameraOn && cameraAccess === "pending"
      ? "camera"
      : micWanted && micAccess === "pending"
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
  /* What the device buttons say: whether the device is still opening, was
     refused, or is on or off. */
  const micLabel = $derived(
    !micWanted
      ? "Mic off"
      : micAccess === "pending"
        ? "Starting mic…"
        : micAccess === "denied"
          ? "Mic blocked"
          : micOn
            ? "Mic on"
            : "Mic off",
  );
  const cameraLabel = $derived(
    !cameraOn
      ? "Camera off"
      : cameraAccess === "pending"
        ? "Starting camera…"
        : cameraAccess === "denied"
          ? "Camera blocked"
          : "Camera on",
  );

  /* Off, it asks for the mic; refused, it lets the refusal go, so the next
     press asks again; open, it mutes and unmutes. */
  function pressMic() {
    if (!micWanted) {
      micWanted = true;
      micOn = true;
    } else if (micAccess === "denied") {
      micWanted = false;
    } else {
      micOn = !micOn;
    }
  }

  async function join() {
    error = null;
    joining = true;
    try {
      if (needsName) localStorage.setItem("call.name", name);
      const grant = await fetchToken(slug, needsName ? name : null);
      // A muted mic is still published, so unmuting is instant (F-1).
      const sendMic = micWanted ? mic : null;
      if (sendMic) sendMic.enabled = micOn;
      const sendCamera = cameraOn ? camera : null;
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
  <!-- One card on the sky, on the site's paper (`paper`), so the sky shows
       through it. The camera's preview sits small at its head, and only
       while there's a picture to show. -->
  <div class="flex flex-1 items-center justify-center px-5 py-10 appear">
    <section
      class="flex w-full max-w-md flex-col gap-4 rounded-2xl paper p-5 text-ink"
    >
      {#if camera}
        <div
          class="mx-auto aspect-video w-48 overflow-hidden rounded-xl bg-gray-900 ring-1 ring-black/5"
        >
          <video
            bind:this={video}
            autoplay
            playsinline
            muted
            class="size-full -scale-x-100 object-cover"
          ></video>
        </div>
      {/if}
      {#if mic}
        <!-- The mic's level, so the caller sees it hears them. -->
        <div class="h-1.5 overflow-hidden rounded-full bg-ink/10">
          <div
            class="h-full rounded-full bg-emerald-500 transition-[width] duration-[60ms] ease-linear"
            style:width="{Math.round(level * 100)}%"
          ></div>
        </div>
      {/if}
      {#if needsName}
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="field"
          placeholder="Name"
          bind:value={name}
          maxlength={40}
          autofocus
        />
      {/if}
      <!-- Each device's button, its icon alone, beside its picker. A
           picker shows once the browser has granted a device, which is
           when it names them; till then its button keeps its row, held to
           the first column. A device on is pressed, one waiting on the
           browser spins, and one refused is red. -->
      <div class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
        <button
          class="col-start-1 button-icon"
          aria-label={cameraLabel}
          title={cameraLabel}
          aria-pressed={cameraOn && cameraAccess === "granted"}
          data-off={cameraOn && cameraAccess === "denied" ? true : undefined}
          onclick={() => (cameraOn = !cameraOn)}
        >
          {#if cameraOn && cameraAccess === "pending"}
            <LoaderCircle size={18} class="animate-spin" />
          {:else if cameraOn && cameraAccess === "granted"}
            <Video size={18} />
          {:else}
            <VideoOff size={18} />
          {/if}
        </button>
        <DevicePicker
          label="Camera"
          devices={devices.cameras}
          value={choice.camera}
          onChange={(camera) => pick({ camera })}
        />
        <button
          class="col-start-1 button-icon"
          aria-label={micLabel}
          title={micLabel}
          aria-pressed={micWanted && micAccess === "granted" && micOn}
          data-off={micWanted && micAccess === "denied" ? true : undefined}
          onclick={pressMic}
          disabled={micWanted && micAccess === "pending"}
        >
          {#if micWanted && micAccess === "pending"}
            <LoaderCircle size={18} class="animate-spin" />
          {:else if micWanted && micAccess === "granted" && micOn}
            <Mic size={18} />
          {:else}
            <MicOff size={18} />
          {/if}
        </button>
        <DevicePicker
          label="Microphone"
          devices={devices.mics}
          value={choice.mic}
          onChange={(mic) => pick({ mic })}
        />
        <button
          class="col-start-1 button-icon"
          aria-label="Test speaker"
          title="Test speaker"
          onclick={() => void playTestTone(choice.speaker)}
        >
          <Volume2 size={18} />
        </button>
        {#if canPickSpeaker()}
          <DevicePicker
            label="Speaker"
            devices={devices.speakers}
            value={choice.speaker}
            onChange={(speaker) => pick({ speaker })}
          />
        {/if}
      </div>
      <!-- Says why the call can't be joined, or why joining failed, in
           place of its label; a failure can be tried again. -->
      <button
        class="button-main w-full"
        data-off={refusal || error ? true : undefined}
        disabled={joining ||
          waitingFor !== null ||
          (needsName && !name.trim()) ||
          !!refusal}
        onclick={() => void join()}
      >
        {refusal
          ? refusalText[refusal]
          : joining
            ? "Joining…"
            : (error ?? "Join")}
      </button>
    </section>
  </div>
{/if}
