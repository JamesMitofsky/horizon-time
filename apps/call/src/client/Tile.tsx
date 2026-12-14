import { useEffect, useRef } from "react";
import type { ParticipantView } from "../shared/protocol.ts";
import type { CallController } from "./controller.ts";

const QUALITY_LABEL = {
  good: "Good connection",
  fair: "Fair connection",
  poor: "Poor connection",
} as const;

export function Video({
  track,
  mirror,
  contain,
}: {
  track: MediaStreamTrack | null;
  mirror?: boolean;
  contain?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current)
      ref.current.srcObject = track ? new MediaStream([track]) : null;
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`${mirror ? "mirror" : ""} ${contain ? "contain" : ""}`}
    />
  );
}

/** One participant's tile. Remote tiles report their size and whether
 * they're on screen, which decides the layer they pull (C-5). */
export function Tile(props: {
  controller: CallController;
  participant: ParticipantView;
  track: MediaStreamTrack | null;
  self: boolean;
  featured: boolean;
  speaking: boolean;
  isHost: boolean;
}) {
  const { controller, participant: p, self, featured } = props;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || self) return;
    let width = el.clientWidth;
    let visible = true;
    const report = () =>
      controller.reportTile({ participantId: p.id, width, visible, featured });
    const resize = new ResizeObserver(([entry]) => {
      width = entry!.contentRect.width;
      report();
    });
    const intersect = new IntersectionObserver(([entry]) => {
      visible = entry!.isIntersecting;
      report();
    });
    resize.observe(el);
    intersect.observe(el);
    report();
    return () => {
      resize.disconnect();
      intersect.disconnect();
      controller.reportTile({ participantId: p.id, gone: true });
    };
  }, [controller, p.id, self, featured]);

  return (
    <div
      ref={ref}
      className={`tile ${featured ? "featured" : ""} ${props.speaking ? "speaking" : ""}`}
    >
      {props.track && p.cameraOn ? (
        <Video track={props.track} mirror={self} />
      ) : (
        <div className="avatar">{p.name.slice(0, 1).toUpperCase()}</div>
      )}
      <div className="label">
        {p.handRaised && <span title="Hand raised">✋</span>}
        {!p.micOn && <span title="Muted">🔇</span>}
        <span>
          {p.name}
          {self ? " (you)" : ""}
        </span>
        {p.quality && (
          <span
            className={`quality ${p.quality}`}
            title={QUALITY_LABEL[p.quality]}
          />
        )}
        {p.reconnecting && <span className="muted">reconnecting…</span>}
      </div>
      {props.isHost && !self && (
        <div className="host-menu">
          {p.micOn && (
            <button
              onClick={() =>
                controller.host({ action: "mute", participantId: p.id })
              }
            >
              Mute
            </button>
          )}
          <button
            onClick={() =>
              controller.host({ action: "remove", participantId: p.id })
            }
          >
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

/** Plays one remote mic. Browsers may refuse to start audio before the
 * user has interacted with the page; that's reported, not swallowed (C-2). */
export function AudioSink({
  track,
  sinkId,
  onBlocked,
}: {
  track: MediaStreamTrack;
  sinkId: string;
  onBlocked: () => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.srcObject = new MediaStream([track]);
    el.play().catch(
      (e: DOMException) => e.name === "NotAllowedError" && onBlocked(),
    );
  }, [track, onBlocked]);
  useEffect(() => {
    const el = ref.current as
      (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (el?.setSinkId && sinkId)
      void el.setSinkId(sinkId).catch(() => undefined);
  }, [sinkId]);
  return <audio ref={ref} autoPlay />;
}
