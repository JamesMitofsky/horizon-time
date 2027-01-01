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
  // The pre-join screen (C-1): the devices asked for one at a time, a
  // camera preview, a mic level, with no words beyond the buttons, which
  // say themselves what's wrong: a device blocked, a call full. Nothing asks
  // the browser for a device until its button is pressed, so the page opens
  // with no permission prompt; but a device the browser already lets this
  // site use opens by itself, since opening it prompts no one. The mic is
  // offered first; once the browser
  // has answered for it, the camera; once it has answered for that, the
  // speaker's test. Join joins with whatever has been turned on (the spec's
  // "join without devices" is joining before that), and waits only for a
  // device asked for and not yet answered.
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
    grantIsSilent,
    levelMeter,
    listDevices,
    loadChoice,
    playTestTone,
    saveChoice,
    type Devices,
  } from "../media.ts";
  import {
    ChevronRight,
    LoaderCircle,
    Mic,
    MicOff,
    Video,
    VideoOff,
    Volume2,
  } from "@lucide/svelte";
  import { cubicOut } from "svelte/easing";
  import { prefersReducedMotion } from "svelte/motion";
  import { fade, slide } from "svelte/transition";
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
  /** Whether the browser has ever granted the device here. Until it has,
      the device is offered as a request, a button that says so; after, as
      its toggle beside its picker, even while it's off or reopening. */
  let cameraKnown = $state(false);
  let micKnown = $state(false);
  /** How far the requests have come, and never back: 0 offers the mic,
      1 the camera too, once the browser has answered for the mic either
      way, and 2 the speaker's test, once it has answered for the camera. */
  let step = $state(0);
  /** Whether the preview is showing a picture: from its first frame, so
      it opens on one rather than on black. */
  let live = $state(false);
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

  // A device the browser has already granted this site opens at once, as if
  // its request had been pressed and answered, so the caller isn't asked to
  // press for what needs no asking. Only "granted" counts: "prompt" would
  // put a prompt on the page as it opens. A browser that can't say (one
  // without the camera and microphone names throws) leaves the requests as
  // they are, and so does one whose "granted" can still prompt.
  $effect(() => {
    if (!grantIsSilent()) return;
    let current = true;
    const granted = (name: "camera" | "microphone") =>
      navigator.permissions
        ?.query({ name: name as PermissionName })
        .then((p) => current && p.state === "granted")
        .catch(() => false) ?? Promise.resolve(false);
    void granted("microphone").then((yes) => {
      if (!yes || micWanted) return;
      micKnown = true;
      micWanted = true;
      micOn = true;
    });
    void granted("camera").then((yes) => {
      if (!yes || cameraOn) return;
      cameraKnown = true;
      cameraOn = true;
    });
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
      (a) => {
        cameraAccess = a;
        if (a === "granted") cameraKnown = true;
        if (a !== "pending") step = Math.max(step, 2);
      },
    );
  });

  $effect(() => {
    if (!micWanted) return;
    return open(
      getMic,
      micId,
      (t) => (mic = t),
      (a) => {
        micAccess = a;
        if (a === "granted") micKnown = true;
        if (a !== "pending") step = Math.max(step, 1);
      },
    );
  });

  // A new picture opens from nothing at its first frame. A camera that goes
  // keeps its stream on the element, so the preview closes on its last
  // frame rather than on black.
  $effect(() => {
    live = false;
    if (video && camera) video.srcObject = new MediaStream([camera]);
  });

  const motion = $derived(prefersReducedMotion.current ? 0 : 1);
  const unfold = $derived({ duration: 450 * motion, easing: cubicOut });

  // The preview takes the camera's shape, so a phone's portrait camera isn't
  // cropped to a landscape box: the shape the camera says it sends, then
  // the picture's own once it plays.
  let measured = $state(0);
  const previewAspect = $derived.by(() => {
    if (measured) return measured;
    const { width, height } = camera?.getSettings() ?? {};
    return width && height ? width / height : 16 / 9;
  });
  function measure() {
    if (video?.videoWidth && video.videoHeight)
      measured = video.videoWidth / video.videoHeight;
  }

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
    micWanted && micAccess === "pending"
      ? "microphone"
      : cameraOn && cameraAccess === "pending"
        ? "camera"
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
  /* What the device buttons say: asked for or not yet, still opening,
     refused, or on or off. */
  const micLabel = $derived(
    !micWanted
      ? micKnown
        ? "Mic off"
        : "Request microphone"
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
      ? cameraKnown
        ? "Camera off"
        : "Request camera"
      : cameraAccess === "pending"
        ? "Starting camera…"
        : cameraAccess === "denied"
          ? "Camera blocked"
          : "Camera on",
  );
  /** The preview's place opens once the browser has given the camera, so
      no empty box waits under a prompt, and only beneath the camera's
      row, which a camera already granted can beat to the page. It closes
      when the camera's turned off or refused. */
  const stageOpen = $derived(
    step >= 1 && cameraOn && cameraAccess === "granted",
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
  <!-- No card: the rows stand on the sky by themselves, and rise in.
       They unfold one at a time, the mic's first, and the preview
       opens beneath them, above Join. -->
  <div class="flex flex-1 items-center justify-center px-5 py-10">
    <section class="flex w-full max-w-md rise flex-col text-ink">
      {#if needsName}
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="mb-3 h-12 w-full rounded-xl border border-white/60 bg-white/25 px-4 text-sm text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.6)] backdrop-blur-xl placeholder:text-ink/50 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:outline-none dark:border-white/10 dark:bg-white/5"
          placeholder="Your name"
          bind:value={name}
          maxlength={40}
          autofocus
        />
      {/if}

      <!-- The devices, a list of rows. A device not yet granted is a
           request: its icon and what it asks; waiting on the browser,
           it spins; refused, it's red and says so, and pressing it lets the
           refusal go. Granted, it becomes its toggle beside its picker,
           which names the device over how it stands: the toggle pressed
           when on, spinning while it reopens, red if refused. -->
      {#snippet request(
        Icon: typeof Video,
        label: string,
        pending: boolean,
        denied: boolean,
        onclick: () => void,
      )}
        <button
          class="device-row-button"
          aria-label={label}
          data-off={denied || undefined}
          disabled={pending}
          {onclick}
        >
          <span class="device-icon">
            {#if pending}
              <LoaderCircle size={20} strokeWidth={1.75} class="animate-spin" />
            {:else}
              <Icon size={20} strokeWidth={1.75} />
            {/if}
          </span>
          <span
            class="min-w-0 flex-1 self-center truncate pl-4 text-sm font-semibold"
          >
            {label}
          </span>
          <ChevronRight
            size={16}
            class="mr-4 shrink-0 self-center opacity-60"
          />
        </button>
      {/snippet}

      <div class="flex flex-col">
        {#if micKnown}
          <div class="device-row" in:fade={{ duration: 250 * motion }}>
            <!-- The mic's level fills its button from below while it's
                 on, so the caller sees it hears them. -->
            <button
              class="device-icon"
              aria-label={micLabel}
              title={micLabel}
              aria-pressed={micWanted && micAccess === "granted" && micOn}
              data-off={micWanted && micAccess === "denied" ? true : undefined}
              onclick={pressMic}
              disabled={micWanted && micAccess === "pending"}
            >
              {#if mic && micOn}
                <span
                  class="absolute inset-0 origin-bottom bg-emerald-400/35 transition-[scale] duration-[60ms] ease-linear"
                  style:scale="1 {level}"
                ></span>
              {/if}
              {#if micWanted && micAccess === "pending"}
                <LoaderCircle
                  size={20}
                  strokeWidth={1.75}
                  class="relative animate-spin"
                />
              {:else if micWanted && micAccess === "granted" && micOn}
                <Mic size={20} strokeWidth={1.75} class="relative" />
              {:else}
                <MicOff size={20} strokeWidth={1.75} class="relative" />
              {/if}
            </button>
            <DevicePicker
              label="Microphone"
              devices={devices.mics}
              value={choice.mic}
              onChange={(mic) => pick({ mic })}
            />
          </div>
        {:else}
          {@render request(
            micWanted && micAccess === "denied" ? MicOff : Mic,
            micLabel,
            micWanted && micAccess === "pending",
            micWanted && micAccess === "denied",
            pressMic,
          )}
        {/if}

        {#if step >= 1}
          <div class="pt-2" transition:slide={unfold}>
            {#if cameraKnown}
              <div class="device-row" in:fade={{ duration: 250 * motion }}>
                <button
                  class="device-icon"
                  aria-label={cameraLabel}
                  title={cameraLabel}
                  aria-pressed={cameraOn && cameraAccess === "granted"}
                  data-off={cameraOn && cameraAccess === "denied"
                    ? true
                    : undefined}
                  onclick={() => (cameraOn = !cameraOn)}
                >
                  {#if cameraOn && cameraAccess === "pending"}
                    <LoaderCircle
                      size={20}
                      strokeWidth={1.75}
                      class="animate-spin"
                    />
                  {:else if cameraOn && cameraAccess === "granted"}
                    <Video size={20} strokeWidth={1.75} />
                  {:else}
                    <VideoOff size={20} strokeWidth={1.75} />
                  {/if}
                </button>
                <DevicePicker
                  label="Camera"
                  devices={devices.cameras}
                  value={choice.camera}
                  onChange={(camera) => pick({ camera })}
                />
              </div>
            {:else}
              {@render request(
                cameraOn && cameraAccess === "denied" ? VideoOff : Video,
                cameraLabel,
                cameraOn && cameraAccess === "pending",
                cameraOn && cameraAccess === "denied",
                () => (cameraOn = !cameraOn),
              )}
            {/if}
          </div>
        {/if}

        {#if step >= 2}
          <!-- The speaker's test beside its picker where the browser lets a
               page pick one; elsewhere a row of its own. -->
          <div class="pt-2" transition:slide={unfold}>
            {#if canPickSpeaker() && devices.speakers.length}
              <div class="device-row">
                <button
                  class="device-icon"
                  aria-label="Test speaker"
                  title="Test speaker"
                  onclick={() => void playTestTone(choice.speaker)}
                >
                  <Volume2 size={20} strokeWidth={1.75} />
                </button>
                <DevicePicker
                  label="Speaker"
                  devices={devices.speakers}
                  value={choice.speaker}
                  onChange={(speaker) => pick({ speaker })}
                />
              </div>
            {:else}
              {@render request(
                Volume2,
                "Test speaker",
                false,
                false,
                () => void playTestTone(choice.speaker),
              )}
            {/if}
          </div>
        {/if}
      </div>

      <!-- The preview's place unfolds once the camera is given, softly
           lit until its first frame; then the picture opens from its
           middle (`iris`), and it closes the same way. -->
      {#if stageOpen}
        <!-- An inline-size container, so a portrait preview can be sized
             against the column: a landscape one is as wide as it, a
             portrait one as tall as it is wide. -->
        <div
          class="[container-type:inline-size] pt-4"
          transition:slide={unfold}
        >
          <div
            class="relative mx-auto overflow-hidden rounded-2xl bg-ink/5 ring-1 ring-white/50 dark:ring-white/10"
            style:aspect-ratio={previewAspect}
            style:width={previewAspect >= 1
              ? "100%"
              : `${previewAspect * 100}cqw`}
          >
            {#if !live}
              <div
                class="absolute inset-0 animate-pulse bg-[radial-gradient(circle_at_50%_55%,rgb(255_255_255/0.55),transparent_70%)] dark:bg-[radial-gradient(circle_at_50%_55%,rgb(255_255_255/0.08),transparent_70%)]"
                out:fade={{ duration: 600 * motion }}
              ></div>
            {/if}
            <div class="absolute inset-0 iris" data-live={live || undefined}>
              <video
                bind:this={video}
                autoplay
                playsinline
                muted
                onloadeddata={() => (live = true)}
                onloadedmetadata={measure}
                onresize={measure}
                class="size-full -scale-x-100 object-cover"
              ></video>
            </div>
          </div>
        </div>
      {/if}

      <!-- Join unfolds once the browser has answered for the mic and
           the camera, the last of the steps, or from the start when the call
           can't be joined, so nobody sets up for a call that's full. It
           says why the call can't be joined, or why joining failed, in
           place of its label; a failure can be tried again. -->
      {#if step >= 2 || refusal}
        <div class="pt-5" transition:slide={unfold}>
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
        </div>
      {/if}
    </section>
  </div>
{/if}
