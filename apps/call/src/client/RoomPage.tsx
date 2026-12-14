import { useEffect, useState } from "react";
import { refusalText } from "./api.ts";
import { CallView } from "./CallView.tsx";
import { CallController } from "./controller.ts";
import { navigate } from "./main.tsx";
import { PreJoin, type Joined } from "./PreJoin.tsx";

type Phase =
  | { kind: "prejoin" }
  | { kind: "call"; controller: CallController }
  | { kind: "over"; reason: string };

const OVER_TEXT: Record<string, string> = {
  left: "You left the call.",
  ...refusalText,
};

export function RoomPage({ slug }: { slug: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: "prejoin" });

  useEffect(() => {
    if (phase.kind !== "call") return;
    const c = phase.controller;
    const unsubscribe = c.subscribe(() => {
      const s = c.getSnapshot().signal;
      if (s.kind === "ended") {
        c.dispose();
        // `refused:full` and the like: the code before the colon.
        setPhase({ kind: "over", reason: s.reason.split(":").pop()! });
      }
    });
    return () => {
      unsubscribe();
    };
  }, [phase]);

  // Leaving the page leaves the call.
  useEffect(() => {
    if (phase.kind !== "call") return;
    const c = phase.controller;
    const onUnload = () => c.leave();
    addEventListener("pagehide", onUnload);
    return () => removeEventListener("pagehide", onUnload);
  }, [phase]);

  if (phase.kind === "prejoin")
    return (
      <PreJoin
        slug={slug}
        onJoin={(j: Joined) =>
          setPhase({
            kind: "call",
            controller: new CallController(
              slug,
              j.guestName,
              j.grant,
              j.local,
              j.choice,
            ),
          })
        }
      />
    );
  if (phase.kind === "call")
    return <CallView controller={phase.controller} slug={slug} />;
  return (
    <main className="page narrow">
      <h1>{OVER_TEXT[phase.reason] ?? "The call ended."}</h1>
      <div className="row">
        {!["removed", "ended", "not-found", "closed", "budget"].includes(
          phase.reason,
        ) && (
          <button
            className="primary"
            onClick={() => setPhase({ kind: "prejoin" })}
          >
            Rejoin
          </button>
        )}
        <button onClick={() => navigate("/")}>Home</button>
      </div>
    </main>
  );
}
