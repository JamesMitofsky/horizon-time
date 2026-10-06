# Favorite-places map: clustering and its transitions

Handoff note. The clustering works; how it _animates_ is the open problem.

## What the map does now

`FavoritePlacesMap.svelte` groups nearby places into numbered bubbles when zoomed
out, and shows individual teardrop pins when zoomed in. Clicking a bubble eases
the camera to the zoom where that group splits. Clicking a pin opens its popup.

Grouping is verified against the real 35 places: 2 bubbles at world zoom, 6
bubbles + 19 pins at z13, all 35 pins from z14 up. Never more than 35 markers.

## Files

| File                                              | Role                                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/components/islands/FavoritePlacesMap.svelte` | The island. Filters → GeoJSON features → markers. Owns the popup and `fitBounds`.                |
| `src/components/islands/MapClusterMarkers.svelte` | Clustering + marker rendering + transitions. **Where the animation lives.**                      |
| `src/components/islands/MapPin.svelte`            | One teardrop, inline SVG, CSS `drop-shadow()`.                                                   |
| `src/lib/map-icons.ts`                            | `categoryPinSvg()` builds the pin markup. Also the sprite badges the _other_ two maps still use. |

The bike-parking and printer maps are unrelated and still use GPU sprite symbol
layers. Do not "unify" them into this without reading the next section first.

## Why this is DOM markers and not a symbol layer

It was a clustered `<GeoJSONSource>` + `CircleLayer` + `SymbolLayer` first. That
version could not animate, for a reason that is structural in MapLibre rather
than a matter of configuration:

- `OpacityState` computes `opacity = (skipFade && placed) ? 1 : 0`, and
  `skipFade` is forced true for any layer with `*-allow-overlap` set. Arriving
  symbols therefore snap to full opacity, while departing symbols still ramp
  down over `fadeDuration`. A fade that only runs one way — visually, the old
  count lingers over pins that flashed in beneath it.
- Turning `allow-overlap` off restores the two-way fade but hands placement to
  the collision system, which drops overlapping pins outright. Measured on this
  site's own data with MapLibre's collision-box geometry: 14 of 35 pins
  suppressed at z14, 6 at z15, 2 at z16. Places silently vanishing is worse than
  a flash.

Both are dead ends. Do not spend time re-deriving them.

Clustering is `supercluster` called directly (the same index MapLibre runs
inside its tiles) rather than via source options — that keeps the grouping in
the component, and makes `getClusterExpansionZoom` synchronous instead of a
worker round trip.

## Why the transitions have to be `|global`

The first time this was watched in a browser, pins snapped to full opacity at
the zoom that revealed them — no fade in, and none out either. The cause is a
Svelte rule rather than anything about maps, and it is worth stating precisely
because the symptom is silence: nothing errors, the transition simply never
runs.

A Svelte transition is **local** by default. Local means it plays only when its
own nearest enclosing _block_ is what changed. The markers' buttons are written
in `MapClusterMarkers`, but they are handed to `<Marker>` as a snippet, and
`Marker` renders that snippet inside an `{#if content}` block of its own. So
the nearest block is one being created for the first time, together with the
marker — and a local transition reads that as "a parent made me, sit still".

The exit is lost for a related reason. `pause_children` collects the
transitions to await before destroying an effect, and it clears its `local`
flag the moment it descends into a component. Below a component boundary only
`is_global` transitions are collected at all.

Marking both directions `|global` fixes both. Once the outro _is_ collected,
`pause_effect` defers `destroy_effect` until it finishes, and `onDestroy` — and
so `Marker`'s `marker.remove()` — runs after the animation rather than through
it. No machinery is needed to hold departing markers mounted.

Sources, if this needs re-deriving: `svelte/src/internal/client/dom/elements/transitions.js`
(the `is_intro && should_intro` gate) and `svelte/src/internal/client/reactivity/effects.js`
(`pause_children`, `pause_effect`).

## Running it

The dev server on `localhost:4321` belongs to a _different_ project (it serves
`/jobs`, `/restaurants`); several sibling worktrees serve this site on nearby
ports. Confirm which port is _this_ checkout before trusting what you see:

```sh
curl -s -o /dev/null -w '%{http_code}\n' \
  "http://localhost:PORT/@fs$PWD/src/components/islands/MapClusterMarkers.svelte"
```

200 means that server's Vite root is this directory; 403 means it is a
different worktree. Ask the user to start a server rather than starting or
restarting one yourself.

## What to investigate, in order

1. **Look at it first.** Load `/stuff/favorite-places/`, zoom across z13→z14,
   and click a bubble. Decide whether the problem is "no transition at all" or
   "transition plays but feels wrong" — they have completely different causes.
   If it is the former, re-read the section above: something lost `|global`.

2. **If everything re-animates on every zoom step**, look at `keyOf()`. Cluster
   ids change whenever supercluster re-groups, so bubbles are _expected_ to
   remount — but a point that stays a point should keep its element and stay
   still. That relies on each feature carrying a stable `id` (currently the
   place name, set in the island).

3. **If it animates but reads badly**, the constants are all at the top of
   `MapClusterMarkers.svelte`: `IN_DURATION`, `OUT_DURATION`, `STAGGER`,
   `MAX_STAGGER`, `EXPAND_DURATION`. The stagger is what makes a cluster open as
   a ripple; set it to 0 first to see whether it is helping or hurting.

4. **If pins jitter or fight the camera**, check the transform ownership.
   MapLibre sets `transform` on the marker's own element; the Svelte `scale`
   transition sets `transform` on the `<button>` inside it. Those must stay on
   separate elements.

## Verifying a change

```sh
pnpm dlx svelte-check --tsconfig ./tsconfig.json --threshold error --output machine
pnpm build
```

`pnpm exec astro check` does **not** type-check `.svelte` files — it reports
zero errors on a Svelte file containing `const nope: number = "x"`. Use
`svelte-check`. Two classes of its output are `pnpm dlx` sandbox noise and can be
ignored: `Cannot find namespace 'GeoJSON'` and `Cannot find module
'@/components/…​.astro'`. Both hit untouched files equally.

## Tuning knobs worth knowing

In `FavoritePlacesMap.svelte`: `CLUSTER_RADIUS` (45px, grouping distance in
screen pixels) and `CLUSTER_MAX_ZOOM` (`FOCUS_ZOOM - 1`, the last zoom that
groups). The latter is derived rather than picked — a place is only selectable
by clicking its own pin, and clicking one focuses the map at `FOCUS_ZOOM`, so
ending clustering one zoom below guarantees a selected place is never swallowed
by a bubble. Keep that relationship if you change either number.

`MapClusterMarkers` queries the whole world rather than the viewport. That is
deliberate: viewport querying adds and removes markers at the screen edge on
every pan, and each one would run a transition — pins fading in as you scroll
toward them. It only works because the dataset is small. A map with thousands of
points would need viewport querying plus a different answer to that problem.
