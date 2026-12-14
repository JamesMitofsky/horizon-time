import {
  useCallback,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { ParticipantView } from "../shared/protocol.ts";
import type { CallController } from "./controller.ts";
import { canShareScreen } from "./media.ts";
import { AudioSink, Tile, Video } from "./Tile.tsx";

type Layout = "grid" | "speaker";
type Panel = "people" | "chat" | null;

export function CallView({
  controller,
  slug,
}: {
  controller: CallController;
  slug: string;
}) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [layout, setLayout] = useState<Layout>("grid");
  const [panel, setPanel] = useState<Panel>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const onBlocked = useCallback(() => setAudioBlocked(true), []);

  const self = s.self;
  const isHost = self?.role === "host";
  const others = s.participants.filter((p) => p.id !== self?.id);
  const remote = (pid: string, trackName: "camera" | "screen" | "mic") =>
    s.remotes.find((r) => r.participantId === pid && r.trackName === trackName)
      ?.track ?? null;

  const sharer =
    s.publications.find((p) => p.trackName === "screen")?.participantId ?? null;
  const screenTrack =
    sharer === self?.id ? s.screen : sharer ? remote(sharer, "screen") : null;
  // Speaker view features the active speaker, else whoever joined first.
  // The roster drops someone who leaves a moment before the speaker does.
  const featured =
    !sharer && layout === "speaker"
      ? (others.find((p) => p.id === s.speaker) ?? others[0] ?? null)
      : null;
  const featuredId = featured?.id ?? null;
  const reconnecting =
    s.signal.kind === "reconnecting" ||
    s.connection === "disconnected" ||
    s.connection === "failed";

  const tile = (p: ParticipantView) => (
    <Tile
      key={p.id}
      controller={controller}
      participant={p}
      track={p.id === self?.id ? s.camera : remote(p.id, "camera")}
      self={p.id === self?.id}
      featured={p.id === featuredId}
      speaking={p.id === s.speaker}
      isHost={isHost}
    />
  );
  const everyone = self
    ? [...others, s.participants.find((p) => p.id === self.id) ?? self]
    : others;
  const strip = everyone.filter((p) => p.id !== featuredId);

  return (
    <div className="call">
      <header>
        <button
          onClick={() => {
            void navigator.clipboard.writeText(`${location.origin}/r/${slug}`);
            setCopied(true);
          }}
        >
          {copied ? "Link copied" : "Copy link"}
        </button>
        {s.locked && <span className="pill">Locked</span>}
        {s.profile !== "standard" && (
          <span className="pill">
            {s.profile === "economy" ? "Economy video" : "Audio-first"}
          </span>
        )}
        {s.degraded && (
          <span className="pill warn">
            Weak connection: showing the speaker only
          </span>
        )}
        {isHost && s.budgetWarning && (
          <span className="pill warn">
            Over 80% of this month's video allowance
          </span>
        )}
        <span className="spacer" />
        <button
          onClick={() => setLayout(layout === "grid" ? "speaker" : "grid")}
        >
          {layout === "grid" ? "Speaker view" : "Grid view"}
        </button>
        <button onClick={() => setPanel(panel === "people" ? null : "people")}>
          People ({s.participants.length})
        </button>
        <button onClick={() => setPanel(panel === "chat" ? null : "chat")}>
          Chat
        </button>
      </header>

      {reconnecting && <div className="banner">Reconnecting…</div>}
      {audioBlocked && (
        <button
          className="banner action"
          onClick={() => {
            for (const el of document.querySelectorAll("audio")) void el.play();
            setAudioBlocked(false);
          }}
        >
          Click to enable audio
        </button>
      )}
      {s.error && <div className="banner warn">{s.error}</div>}

      <div className="body">
        {screenTrack || featured ? (
          <div className="stage">
            <div className="main">
              {screenTrack ? (
                <div className="tile featured">
                  <Video track={screenTrack} contain />
                </div>
              ) : (
                featured && tile(featured)
              )}
            </div>
            <div className="strip">
              {(screenTrack ? everyone : strip).map(tile)}
            </div>
          </div>
        ) : (
          <div
            className="grid"
            style={
              {
                "--cols": Math.ceil(Math.sqrt(everyone.length || 1)),
              } as CSSProperties
            }
          >
            {everyone.map(tile)}
          </div>
        )}

        {panel === "people" && (
          <aside>
            <h2>People</h2>
            {isHost && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={s.locked}
                  onChange={(e) =>
                    controller.host({
                      action: "lock",
                      locked: e.target.checked,
                    })
                  }
                />
                Lock the call
              </label>
            )}
            <ul className="people">
              {s.participants.map((p) => (
                <li key={p.id}>
                  {p.handRaised && "✋ "}
                  {p.name}
                  {p.role === "host" && <span className="muted"> host</span>}
                  {!p.micOn && " 🔇"}
                </li>
              ))}
            </ul>
          </aside>
        )}
        {panel === "chat" && (
          <aside className="chat">
            <h2>Chat</h2>
            <ol>
              {s.chat.map((m) => (
                <li key={`${m.from}-${m.at}`}>
                  <b>{m.name}</b> {m.text}
                </li>
              ))}
            </ol>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) controller.sendChat(draft);
                setDraft("");
              }}
            >
              <input
                value={draft}
                maxLength={2000}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Message everyone"
              />
            </form>
          </aside>
        )}
      </div>

      <footer>
        <button
          className={s.micOn ? "" : "off"}
          onClick={() =>
            void controller.toggleMic().catch(controller.showError)
          }
        >
          {s.micOn ? "Mute" : "Unmute"}
        </button>
        <button
          className={s.cameraOn ? "" : "off"}
          onClick={() =>
            void controller.toggleCamera().catch(controller.showError)
          }
        >
          {s.cameraOn ? "Stop camera" : "Start camera"}
        </button>
        {canShareScreen() &&
          (s.screen ? (
            <button onClick={() => void controller.stopScreen()}>
              Stop sharing
            </button>
          ) : (
            <>
              <button
                disabled={!!sharer}
                onClick={() =>
                  void controller.shareScreen(false).catch(controller.showError)
                }
              >
                Share screen
              </button>
              <button
                disabled={!!sharer}
                onClick={() =>
                  void controller.shareScreen(true).catch(controller.showError)
                }
              >
                Share video
              </button>
            </>
          ))}
        <button
          className={s.handRaised ? "on" : ""}
          onClick={() => controller.toggleHand()}
        >
          {s.handRaised ? "Lower hand" : "Raise hand"}
        </button>
        <span className="spacer" />
        {isHost && (
          <button
            className="danger"
            onClick={() => controller.host({ action: "end" })}
          >
            End for all
          </button>
        )}
        <button className="danger" onClick={() => controller.leave()}>
          Leave
        </button>
      </footer>

      {s.remotes
        .filter((r) => r.trackName === "mic" && r.track)
        .map((r) => (
          <AudioSink
            key={r.mid}
            track={r.track!}
            sinkId={controller.choice.speaker}
            onBlocked={onBlocked}
          />
        ))}
    </div>
  );
}
