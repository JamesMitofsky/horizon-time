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
  import DevicePicker from "./DevicePicker.svelte";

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
  <main class="page narrow">
    <h1>{refusalText["not-found"]}</h1>
  </main>
{:else}
  <main class="page prejoin">
    <section class="preview">
      <video bind:this={video} autoplay playsinline muted class="mirror"
      ></video>
      {#if !camera}
        <div class="placeholder">
          {cameraAccess === "denied"
            ? "Camera blocked"
            : cameraOn
              ? "Starting camera…"
              : "Camera off"}
        </div>
      {/if}
      <div class="meter">
        <div style:width="{Math.round(level * 100)}%"></div>
      </div>
    </section>
    <section class="setup">
      <h1>Ready to join?</h1>
      {#if refusal}<p class="error">{refusalText[refusal]}</p>{/if}
      {#if needsName}
        <label>
          Your name
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={name} maxlength={40} autofocus />
        </label>
      {/if}
      <div class="row">
        <button onclick={() => (micOn = !micOn)} disabled={!mic}>
          {micOn ? "Mic on" : "Mic off"}
        </button>
        <button onclick={() => (cameraOn = !cameraOn)}>
          {cameraOn ? "Camera on" : "Camera off"}
        </button>
        <button onclick={() => void playTestTone(choice.speaker)}>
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
        <p class="muted">
          {blocked} blocked. Allow access in the browser's site settings, or join
          without them.
        </p>
      {/if}
      {#if !granted}
        <label class="check">
          <input type="checkbox" bind:checked={withoutDevices} />
          Join without camera or microphone
        </label>
      {/if}
      <button
        class="primary"
        disabled={joining ||
          (!withoutDevices && (!granted || waitingFor !== null)) ||
          (needsName && !name.trim()) ||
          !!refusal}
        onclick={() => void join()}
      >
        {joining ? "Joining…" : "Join"}
      </button>
      {#if granted && waitingFor}
        <p class="muted">Waiting for the {waitingFor}…</p>
      {/if}
      {#if error}<p class="error">{error}</p>{/if}
    </section>
  </main>
{/if}
