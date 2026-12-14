// The pre-join screen (C-1): a camera preview, a mic level meter, a
// speaker test and device pickers. Join stays disabled until a device is
// granted or the user chooses to join without one.

import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchMe,
  fetchToken,
  refusalText,
  roomStatus,
  type JoinGrant,
  type Me,
  type RoomStatus,
} from "./api.ts";
import {
  canPickSpeaker,
  getCamera,
  getMic,
  levelMeter,
  listDevices,
  loadChoice,
  playTestTone,
  saveChoice,
  type DeviceChoice,
  type Devices,
} from "./media.ts";

export interface Joined {
  grant: JoinGrant;
  guestName: string | null;
  local: { mic: MediaStreamTrack | null; camera: MediaStreamTrack | null };
  choice: DeviceChoice;
}

type Access = "pending" | "granted" | "denied";

export function PreJoin({
  slug,
  onJoin,
}: {
  slug: string;
  onJoin: (j: Joined) => void;
}) {
  const [me, setMe] = useState<Me | null>(null);
  const [status, setStatus] = useState<RoomStatus | "missing" | null>(null);
  const [name, setName] = useState(
    () => localStorage.getItem("call.name") ?? "",
  );
  const [choice, setChoice] = useState<DeviceChoice>(loadChoice);
  const [devices, setDevices] = useState<Devices>({
    cameras: [],
    mics: [],
    speakers: [],
  });
  const [camera, setCamera] = useState<MediaStreamTrack | null>(null);
  const [mic, setMic] = useState<MediaStreamTrack | null>(null);
  const [access, setAccess] = useState<{ camera: Access; mic: Access }>({
    camera: "pending",
    mic: "pending",
  });
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [withoutDevices, setWithoutDevices] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Tracks the call has taken over. Every other track this screen opened is
  // stopped when it goes, including one granted while joining.
  const handedOff = useRef(new Set<MediaStreamTrack>());

  useEffect(() => {
    void fetchMe().then(setMe);
    roomStatus(slug).then(setStatus, (e) =>
      setStatus(e instanceof ApiError && e.status === 404 ? "missing" : null),
    );
  }, [slug]);

  // Open the chosen camera; reopen when the choice changes.
  useEffect(() => {
    if (!cameraOn) return;
    let track: MediaStreamTrack | null = null;
    let cancelled = false;
    setAccess((a) => ({ ...a, camera: "pending" }));
    getCamera(choice.camera || undefined).then(
      (t) => {
        if (cancelled) return t.stop();
        track = t;
        setCamera(t);
        setAccess((a) => ({ ...a, camera: "granted" }));
        void listDevices().then(setDevices);
      },
      () => {
        if (!cancelled) setAccess((a) => ({ ...a, camera: "denied" }));
      },
    );
    return () => {
      cancelled = true;
      if (track && !handedOff.current.has(track)) track.stop();
      setCamera(null);
    };
  }, [choice.camera, cameraOn]);

  useEffect(() => {
    let track: MediaStreamTrack | null = null;
    let cancelled = false;
    setAccess((a) => ({ ...a, mic: "pending" }));
    getMic(choice.mic || undefined).then(
      (t) => {
        if (cancelled) return t.stop();
        track = t;
        setMic(t);
        setAccess((a) => ({ ...a, mic: "granted" }));
        void listDevices().then(setDevices);
      },
      () => {
        if (!cancelled) setAccess((a) => ({ ...a, mic: "denied" }));
      },
    );
    return () => {
      cancelled = true;
      if (track && !handedOff.current.has(track)) track.stop();
      setMic(null);
    };
  }, [choice.mic]);

  useEffect(() => {
    if (videoRef.current)
      videoRef.current.srcObject = camera ? new MediaStream([camera]) : null;
  }, [camera]);

  useEffect(() => {
    if (!mic) return;
    const meter = levelMeter(mic);
    let frame = requestAnimationFrame(function tick() {
      setLevel(meter.level());
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      meter.close();
    };
  }, [mic]);

  const pick = (patch: Partial<DeviceChoice>) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    saveChoice(next);
  };

  const granted = access.camera === "granted" || access.mic === "granted";
  // Devices open one after the other, and each can wait on its own prompt.
  // Joining before both have settled would silently leave one behind.
  const waitingFor =
    cameraOn && access.camera === "pending"
      ? "camera"
      : access.mic === "pending"
        ? "microphone"
        : null;
  const needsName = me !== null && me.user === null;
  const refusal =
    status === "missing"
      ? "not-found"
      : status && !status.isHost
        ? status.full
          ? "full"
          : status.locked
            ? "locked"
            : null
        : null;

  async function join() {
    setError(null);
    setJoining(true);
    try {
      if (needsName) localStorage.setItem("call.name", name);
      const grant = await fetchToken(slug, needsName ? name : null);
      // A muted mic is still published, so unmuting is instant (F-1).
      const sendMic = !withoutDevices ? mic : null;
      if (sendMic) sendMic.enabled = micOn;
      const sendCamera = cameraOn && !withoutDevices ? camera : null;
      for (const track of [sendMic, sendCamera])
        if (track) handedOff.current.add(track);
      onJoin({
        grant,
        guestName: needsName ? name : null,
        local: { mic: sendMic, camera: sendCamera },
        choice,
      });
    } catch (e) {
      setError(
        e instanceof ApiError
          ? (refusalText[e.message] ?? `Couldn't join (${e.message}).`)
          : String(e),
      );
      setJoining(false);
    }
  }

  if (refusal === "not-found")
    return (
      <main className="page narrow">
        <h1>{refusalText["not-found"]}</h1>
      </main>
    );

  return (
    <main className="page prejoin">
      <section className="preview">
        <video ref={videoRef} autoPlay playsInline muted className="mirror" />
        {!camera && (
          <div className="placeholder">
            {access.camera === "denied"
              ? "Camera blocked"
              : cameraOn
                ? "Starting camera…"
                : "Camera off"}
          </div>
        )}
        <div className="meter" aria-hidden>
          <div style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
      </section>
      <section className="setup">
        <h1>Ready to join?</h1>
        {refusal && <p className="error">{refusalText[refusal]}</p>}
        {needsName && (
          <label>
            Your name
            <input
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
        )}
        <div className="row">
          <button onClick={() => setMicOn(!micOn)} disabled={!mic}>
            {micOn ? "Mic on" : "Mic off"}
          </button>
          <button onClick={() => setCameraOn(!cameraOn)}>
            {cameraOn ? "Camera on" : "Camera off"}
          </button>
          <button onClick={() => void playTestTone(choice.speaker)}>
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
        {canPickSpeaker() && (
          <DevicePicker
            label="Speaker"
            devices={devices.speakers}
            value={choice.speaker}
            onChange={(speaker) => pick({ speaker })}
          />
        )}
        {(access.camera === "denied" || access.mic === "denied") && (
          <p className="muted">
            {access.camera === "denied" && access.mic === "denied"
              ? "Camera and microphone are"
              : access.camera === "denied"
                ? "The camera is"
                : "The microphone is"}{" "}
            blocked. Allow access in the browser's site settings, or join
            without them.
          </p>
        )}
        {!granted && (
          <label className="check">
            <input
              type="checkbox"
              checked={withoutDevices}
              onChange={(e) => setWithoutDevices(e.target.checked)}
            />
            Join without camera or microphone
          </label>
        )}
        <button
          className="primary"
          disabled={
            joining ||
            (!withoutDevices && (!granted || waitingFor !== null)) ||
            (needsName && !name.trim()) ||
            !!refusal
          }
          onClick={() => void join()}
        >
          {joining ? "Joining…" : "Join"}
        </button>
        {granted && waitingFor && (
          <p className="muted">Waiting for the {waitingFor}…</p>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    </main>
  );
}

function DevicePicker(props: {
  label: string;
  devices: MediaDeviceInfo[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (!props.devices.length) return null;
  return (
    <label>
      {props.label}
      <select
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      >
        <option value="">System default</option>
        {props.devices
          .filter((d) => d.deviceId !== "default")
          .map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || d.deviceId.slice(0, 8)}
            </option>
          ))}
      </select>
    </label>
  );
}
