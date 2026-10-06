/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  animate,
  LazyMotion,
  m,
  useMotionValue,
  useMotionValueEvent,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { formatMinutes } from "./hours";
import { tick as hapticTick } from "./haptics";
import { BERRY } from "./map-palette";
import {
  HANDLE_CLASS,
  RULER_ROOT_CLASS,
  RULER_TRACK_CLASS,
  RULER_VIEWPORT_CLASS,
  RULER_VIEWPORT_STYLE,
  TickBody,
  hourlyTicks,
  rulerGeometry,
  tickScale,
  type TickKind,
} from "./time-ruler-shared";
import type { Selected, TimeDomain, SelectedSetter } from "./time-selection";

/**
 * Lifted from the coffee tracker
 * (packages/ui/src/components/cafe-map/TimeRuler.tsx).
 *
 * Two things reach outside the module in the tracker and are wired locally here:
 * the haptic tick came from a UI-runtime context the host app provides (the app
 * drives a real Taptic Engine through Capacitor), and is now the web-only
 * `./haptics`; and the arrow's `text-primary` is the berry literal, as in
 * `TimeRulerStatic`. Everything else — the gesture, the momentum, the springs,
 * the commit rules — is unchanged.
 */

/**
 * Loads framer's gesture + animation features on demand — see
 * motion-features.ts. Everything below renders through `m`, which carries no
 * features of its own, so the library arrives in two pieces: the renderer with
 * this component, and the ~half that reads drags and runs springs as a chunk of
 * its own.
 *
 * Declared at module scope, not inline: a new function identity on every render
 * would have LazyMotion re-run the import each time.
 */
const loadMotionFeatures = () =>
  import("./motion-features").then((mod) => mod.default);

// One tick on the sliding timeline. Its scale is derived from the shared `x`
// MotionValue via useTransform, so it grows as it nears the centre arrow and
// shrinks away — all on framer's frame loop (DOM-direct, no React re-render).
// `offsetPx` is the tick's distance from minute=domain.start along the track, so
// `offsetPx + x` is its signed distance from the viewport centre.
function SlideTick({
  x,
  leftCss,
  offsetPx,
  t,
  kind,
}: {
  x: MotionValue<number>;
  leftCss: string;
  offsetPx: number;
  t: number;
  kind: TickKind;
}) {
  // Same curve the static dial uses, read off framer's frame loop instead of a
  // render — see `tickScale` in time-ruler-shared.
  const scale = useTransform(x, (xv) => tickScale(offsetPx + xv));
  return (
    <span
      className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
      style={{ left: leftCss }}
    >
      <m.span
        className="flex origin-top flex-col items-center"
        style={{ scale }}
      >
        <TickBody t={t} kind={kind} />
      </m.span>
    </span>
  );
}

// Scrubbable time axis: a flat timeline that slides under a fixed centre arrow.
// Callers own the surrounding layout and pass `className` for sizing.
//
// Everything that decides how this *looks* — tick positions, the track's width
// and offset, the centre-magnification curve, the class names — comes from
// time-ruler-shared, which `TimeRulerStatic` renders from too. This module owns
// only the motion: the gesture, the momentum and the springs.
export function TimeRuler({
  domain,
  selected,
  onChange,
  className = "",
}: {
  domain: TimeDomain;
  selected: Selected;
  onChange: SelectedSetter;
  className?: string;
}) {
  // The dial: a mark every 30 min, label on every hour.
  const slideTicks = useMemo(
    () =>
      hourlyTicks(domain.start, domain.end, { step: 30, labelEveryHours: 1 }),
    [domain.start, domain.end],
  );

  // --- Dial motion ----------------------------------------------------------
  // Driven by framer's native `drag` gesture — which gives smooth touch tracking
  // + flick momentum on mobile for free (and sets touch-action so vertical page
  // scroll still works).
  // `x` (px) is the track's horizontal offset; `selected.minutes` stays the
  // committed, 30-min-snapped value the rest of the exhibit reads.
  const slideRef = useRef<HTMLDivElement>(null);
  const {
    PX,
    clampMin,
    snapMin,
    minToX,
    xToMin,
    snapX,
    xLeft,
    trackWidth,
    tickLeft,
    tickOffset,
  } = rulerGeometry(domain);

  const x = useMotionValue(minToX(selected.minutes));
  const [dialDragging, setDialDragging] = useState(false);
  const committedRef = useRef(selected.minutes); // last value WE pushed up
  // Last 30-min gradation passed under the centre arrow — drives a haptic tick
  // per mark the dial sweeps over. Holds the raw minute even during programmatic
  // glides so a settle never spuriously buzzes.
  const lastTickRef = useRef<number | null>(null);
  // True while WE are moving the track programmatically (jump-to-now, keyboard,
  // day/resize rebase). The glide animates `x`, which would otherwise fire the
  // commit below every frame and overwrite the very change that triggered it
  // (e.g. clobbering jump-to-now's `live: true` back to false). Commits should
  // only come from a user gesture, so they're suppressed while this is set.
  const programmaticRef = useRef(false);

  // Commit (decoupled from rendering): as the track passes a 30-min boundary push
  // the snapped minute up, deduped so our own pushes don't retrigger the
  // external-sync effect. Fires during user drag/momentum, since framer animates `x`.
  useMotionValueEvent(x, "change", (px) => {
    // Haptic tick on every 30-min gradation crossed under the arrow: hours thud
    // hardest, half-hour marks lighter. Always advance the ref so post-glide
    // moves don't replay; only buzz on user motion.
    const t30 = Math.round(xToMin(px) / 30) * 30;
    if (t30 !== lastTickRef.current) {
      if (
        lastTickRef.current !== null &&
        !programmaticRef.current &&
        t30 >= domain.start &&
        t30 <= domain.end
      ) {
        hapticTick(t30 % 60 === 0 ? "heavy" : "medium");
      }
      lastTickRef.current = t30;
    }
    if (programmaticRef.current) return;
    const s = snapMin(xToMin(px));
    if (s === committedRef.current) return;
    committedRef.current = s;
    onChange((prev) => ({ ...prev, minutes: s, live: false }));
  });

  // Day switch remaps minute↔x; rebase instantly (not a user move → no commit).
  useEffect(() => {
    programmaticRef.current = true;
    x.set(minToX(selected.minutes));
    programmaticRef.current = false;
    // selected.minutes read fresh; only rebase when the domain changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain.start, domain.end]);

  // External, in-domain changes (jump-to-now, keyboard) move `selected` directly;
  // glide the track to meet them. committedRef guards against our own commits.
  const animRef = useRef<{ stop: () => void } | null>(null);
  useEffect(() => {
    if (selected.minutes === committedRef.current) return;
    committedRef.current = selected.minutes;
    animRef.current?.stop();
    programmaticRef.current = true; // suppress commits over the whole glide
    animRef.current = animate(x, minToX(selected.minutes), {
      type: "spring",
      stiffness: 320,
      damping: 34,
      onComplete: () => {
        programmaticRef.current = false;
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.minutes]);

  // Trackpad / wheel scroll: lock out vertical page scroll completely while
  // wheeling over the timeline dial so timeline scrubbing is the only active scroll.
  useEffect(() => {
    const el = slideRef.current;
    if (!el) return;
    let settle: ReturnType<typeof setTimeout> | undefined;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      animRef.current?.stop();
      programmaticRef.current = false; // user gesture takes over

      const rawDelta =
        Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const delta = e.deltaMode === 1 ? rawDelta * 16 : rawDelta;

      x.set(Math.max(xLeft, Math.min(0, x.get() - delta)));
      clearTimeout(settle);
      settle = setTimeout(() => {
        animRef.current = animate(x, snapX(x.get()), {
          type: "spring",
          stiffness: 500,
          damping: 38,
        });
      }, 45);
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(settle);
      el.removeEventListener("wheel", onWheel);
    };
    // Helpers close over current domain; rebind when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain.start, domain.end, onChange]);

  // Ticks at fixed track positions → memoized so the list builds once, not per
  // frame. Each SlideTick scales itself off `x` (centre = largest). Track is
  // `100% + span·PX` wide and left-anchored, so `50% - half + offset` centres
  // minute=domain.start over the viewport centre at x=0.
  const slideTickEls = useMemo(
    () =>
      slideTicks.map(({ t, kind }) => (
        <SlideTick
          key={t}
          x={x}
          leftCss={tickLeft(t)}
          offsetPx={tickOffset(t)}
          t={t}
          kind={kind}
        />
      )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slideTicks, domain.start, domain.end, x],
  );

  function setMinutes(next: number) {
    onChange((prev) => ({
      ...prev,
      minutes: Math.max(domain.start, Math.min(domain.end, next)),
      live: false,
    }));
  }

  function handleTap(clientX: number) {
    if (dialDragging) return;
    const el = slideRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const deltaPx = clientX - centerX;
    const currentCenterMin = xToMin(x.get());
    const targetMinRaw = currentCenterMin + deltaPx / PX;
    const targetMin = clampMin(Math.round(targetMinRaw / 30) * 30);

    hapticTick("medium");
    onChange((prev) => ({
      ...prev,
      minutes: targetMin,
      live: false,
    }));
  }

  function onHandleKeyDown(e: React.KeyboardEvent<HTMLSpanElement>) {
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        e.preventDefault();
        setMinutes(selected.minutes - 30);
        break;
      case "ArrowRight":
      case "ArrowUp":
        e.preventDefault();
        setMinutes(selected.minutes + 30);
        break;
      case "Home":
        e.preventDefault();
        setMinutes(domain.start);
        break;
      case "End":
        e.preventDefault();
        setMinutes(domain.end);
        break;
    }
  }

  return (
    // Features stream in behind this boundary; `m` renders the markup either
    // way, so the first client render is the same DOM as the static dial's —
    // only the drag starts working a beat later. `strict` makes that permanent:
    // it throws on a plain `motion.*` component, which would quietly pull the
    // whole library back in.
    <LazyMotion features={loadMotionFeatures} strict>
      <m.div
        ref={slideRef}
        onTap={(e, info) => {
          const clientX =
            info?.point?.x ?? (e as unknown as MouseEvent).clientX;
          if (typeof clientX === "number") {
            handleTap(clientX);
          }
        }}
        // h-9 gives a comfortable touch target. No touch-action here — framer's
        // drag sets it on the track so vertical page scroll still works.
        className={`${RULER_ROOT_CLASS} ${className}`}
      >
        {/* Viewport: clips the wider track and fades its edges. */}
        <div className={RULER_VIEWPORT_CLASS} style={RULER_VIEWPORT_STYLE}>
          {/* Draggable track — framer owns the gesture (touch + flick momentum).
              Wider than the viewport (100% + span·PX) and left-anchored so it
              covers the whole strip at every offset; dragTransition snaps the
              momentum target onto the nearest 30-min tick. */}
          <m.div
            className={`${RULER_TRACK_CLASS} ${dialDragging ? "cursor-grabbing" : "cursor-grab"}`}
            style={{ x, width: trackWidth }}
            drag="x"
            dragConstraints={{ left: xLeft, right: 0 }}
            // No elastic rubber-band — the track stays pinned to the finger so the
            // mark under the arrow (and its haptic tick) maps 1:1 to the gesture.
            dragElastic={0}
            dragMomentum
            // Short, snappy momentum: a smaller power + time constant means the
            // throw decays fast and settles near where the finger let go, instead
            // of coasting (and ticking) long after the movement — which read as lag.
            dragTransition={{
              power: 0.12,
              timeConstant: 110,
              modifyTarget: snapX,
              bounceStiffness: 600,
              bounceDamping: 45,
            }}
            onDragStart={() => {
              animRef.current?.stop();
              programmaticRef.current = false; // user took over a mid-glide animation
              setDialDragging(true);
            }}
            onDragEnd={() => setDialDragging(false)}
          >
            {slideTickEls}
          </m.div>
        </div>

        <span
          role="slider"
          tabIndex={0}
          aria-label="Selected time"
          aria-valuemin={domain.start}
          aria-valuemax={domain.end}
          aria-valuenow={selected.minutes}
          aria-valuetext={formatMinutes(selected.minutes)}
          onKeyDown={onHandleKeyDown}
          className={`${HANDLE_CLASS} ${dialDragging ? "cursor-grabbing" : "cursor-grab"}`}
        >
          {/* Pinned beneath the dial, pointing up at its centre — the centre tick
              is the selected reference time. */}
          <ArrowUpIcon
            weight="bold"
            aria-hidden
            color={BERRY}
            className={`h-4 w-4 shrink-0 transition-transform ${
              dialDragging ? "scale-110" : "scale-100"
            }`}
          />
        </span>
      </m.div>
    </LazyMotion>
  );
}
