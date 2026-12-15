# AGENTS.md — the call service

A browser video call for up to 12 people, built to the beta specification
in `docs/beta-spec.md`: WebRTC through Cloudflare Realtime's SFU, with the
room layer written here on Workers and Durable Objects so the whole stack
runs on free tiers. Paths below are relative to `apps/call/`; the
repository's layout and checks are in the root `AGENTS.md`. The spec is
the source of the requirement IDs (F-, H-, C-, N-) used in comments and
tests.

It has nothing to do with Horizon Time's spec or fixtures, and the site
skips deploying for commits that only touch it. It does wear the site's
look: every page is drawn in the site's document and under its sky, in
its design system, all imported from the site's source
(`@horizon-time/web`, apps/web/AGENTS.md says which files). The site's
nav, footer, music, pages and copy stay the site's.

## Two planes

Signaling is ours: one Worker for optional sign-in, room creation and join
tokens, and one Durable Object per room for everything after the WebSocket
opens.
Media never passes through our code. Each browser holds one
`RTCPeerConnection` to the SFU, and the room makes every SFU API call on
its behalf, so the SFU's app secret and the TURN key never reach a
browser. The browser owns the SDP; the room checks each request against
the caller's permissions and the room's publications before forwarding
it.

## Files

- `src/shared/protocol.ts` — every WebSocket message in both directions,
  and `parseClientMessage`, the room's only way in: anything a browser
  sends that it doesn't accept is dropped with an `error`. Close codes in
  `CLOSE` tell the client which closes are final (removed, ended, refused,
  closed) and which are worth a reconnect.
- `src/shared/room.ts` — the room's state and rules with no I/O: the cap
  (`admission`, which counts participants inside their reconnect grace
  period, so a reconnect can't lose its seat to a newcomer), publications
  and subscriptions, and the deadlines the room's alarm runs on.
  `activeEncodings` always keeps `q` on: it gives the SFU's fallback a
  layer to drop to, and the SFU garbage-collects a track that receives no
  packets for 30 s, so a camera with every layer paused would vanish.
- `src/shared/layers.ts` — which RID each tile pulls, per quality
  profile, and the degraded plan below the minimum connection. In
  Standard a tile pulls the smallest layer that fills its picture in
  device pixels (`q` to 480 on the long side, `h` to 960, `f` beyond), so
  a Retina screen gets the sharper layer its pixels can show; then the
  whole plan keeps to a 4.5 Mbps downlink budget, less a screen being
  watched, stepping the largest layers down first and, among those,
  whoever has spoken least recently. Below that the SFU's own per-track
  bandwidth fallback takes over.
- `src/shared/speaker.ts` — the active speaker from receivers' audio
  levels, smoothed, with a hold time so the highlight doesn't flicker.
- `src/shared/mosaic.ts` — how the stage is shared out in panels, one to
  each person on it: rows of equal height, each split evenly between its
  panels, the counts as even as they go and the shorter rows first, as
  many rows as make the smallest picture largest (see
  `src/client/components/` below).
- `src/shared/quality.ts`, `src/shared/budget.ts` — the good/fair/poor
  indicator, and the month's 900 GB budget with its 80% warning.
- `src/worker/location.ts` — where a request roughly is, from
  Cloudflare's IP geolocation (`request.cf`): for the page sky's
  `/api/approximate-location`, and for the room, which the Worker hands
  each WebSocket on to with the caller's place in `X-Call-Place`, set by
  the Worker alone (a copy the browser sent is replaced). The room cleans
  it (`cleanPlace`, rounding to two places) and puts it in the roster, for
  the sky each person's panel is painted with; it's taken again on every
  reconnect.
- `src/worker/index.ts` — the routes. Every POST must carry our own
  `Origin`. The token route's lock and cap checks only spare the user a
  pointless WebSocket; the room enforces both. A participant reconnecting
  after its token expired asks with `resuming: true`, which skips them,
  since its seat is still held. Rate limits (20 rooms per host per hour,
  30 tokens per IP per minute) live in the Ledger.
- `src/worker/location.ts` — `GET /api/approximate-location`, the reader's
  rough place from `request.cf`, which the site's sky asks for
  (apps/web's `lib/viewer-location`), in the shape the site's own route
  answers it from Vercel's headers. Without it the sky would stay on its
  first-paint guess.
- `src/worker/room.ts` — the `Room` Durable Object. State lives in
  storage, not fields, because hibernation rebuilds the object on its next
  event. A refusal is sent as a close code on an accepted socket, since a
  browser can't read the HTTP status of a failed upgrade. A join token is
  single-use (`usedTokens`); the welcome carries a resume secret, and a
  reconnect with it and the same identity takes back the same participant,
  publications and subscriptions. Removal force-closes the participant's
  publications and subscriptions at the SFU, so a browser that ignores the
  close stops receiving too; everyone else is told first (roster, then
  publications), so their tile doesn't wait on that round trip. One screen is shared at a time, the latest
  share winning: publishing a screen takes over from whoever is sharing,
  whose publication is dropped and force-closed at the SFU, and who is
  sent `screen-taken`. Waiting on the SFU or the Ledger lets other events
  in, so anything checked before such a wait (a seat, the one screen
  share) is checked again after it. Telemetry is batched in storage and sent to
  the Ledger about once a minute per full room.
- `src/worker/ledger.ts` — the `Ledger`, one Durable Object for the
  account: the monthly egress counter, 90 days of telemetry, and the rate
  limits. The counter is built from clients' own `bytesReceived`, clamped
  per sample, so a participant can inflate it a little (which can only
  refuse calls early, never cost money); Cloudflare's dashboard is the
  figure that counts, compared weekly.
- `src/worker/sfu.ts` — `MediaTransport` and `CloudflareSfu`, its only
  implementation, after the API reference and OpenAPI schema at
  https://developers.cloudflare.com/realtime/sfu/api/. Track names at the
  SFU are unique per publication (`camera-<random>`), because a closed
  track can linger in a session's records under its name. The self-hosted
  fallback would be a second implementation of this interface.
- `src/worker/auth.ts` — optional GitHub and Google sign-in, both with
  PKCE, a signed session cookie, and a signed guest cookie that gives a
  signed-out browser an identity: a guest's for the host's "remove", and a
  signed-out host's for the rooms it creates. Clearing cookies gets a
  removed guest a new identity, the host's lock being the backstop, and
  costs a signed-out host its host role. `readGuestIdentity` reads the
  cookie without minting one, for routes that only look.
- `src/worker/tokens.ts` — HS256 tokens with WebCrypto. One secret signs
  every kind, so each carries a `use` claim that `verify` checks.
- `src/client/transport.ts` — the browser's connection to the SFU. Every
  negotiation runs through one queue, because the SFU requires a session's
  mutations to be serialized, each finished before the next. It publishes
  the camera with three encodings (the camera's own size, captured at
  1080p on a computer and 720p on a phone and cut to the call's shape
  (`media.ts`), then half and a quarter, capped at
  2.5 Mbps, 800 kbps and 250 kbps; libwebrtc turns the top ones off when
  the uplink can't carry them), asks for Opus DTX by adding `usedtx=1`
  to the SFU's answer (DTX is the receiver's request), pauses the
  encodings the room says nobody pulls, and reconciles subscriptions with
  what the call page wants, retrying the ones that fail: a publication is
  announced before its media reaches the SFU, which refuses pulls until
  then. So the publisher says when it's live (`live`, by mid, once its
  connection is up, and again after a reconnect), the room announces it
  again, and subscribers drop their backoff and pull it at once. SDP goes
  to the SFU as soon as it's set, without waiting for ICE gathering: the
  SFU takes no candidates from the browser, as Cloudflare's own examples
  show, and the wait only held the first publish back while slow TURN
  servers answered. A negotiation that fails or loses its socket halfway is recovered
  by `restart`, never by rolling the offer back, after which Chromium gives
  the next sender no mid. Turning the camera off unpublishes it, which
  releases the hardware; muting the mic only disables the track, so
  unmuting is instant.
- `src/client/signal.ts` — the WebSocket: requests and responses,
  reconnecting with backoff and the resume secret, a fresh token per
  attempt.
- `src/client/controller.ts` — one call outside Svelte: decides what to
  pull from the tiles the page reports, polls the active speaker, sends
  stats every 30 s, follows the system default mic when devices change.
  Whatever goes wrong becomes a notice: plain words, and a debug text
  (the error, the SFU's status and code, what was being done, the time,
  the connection's states, the browser) that the toast copies.
- `src/client/problems.ts` — the plain words for what goes wrong, and only
  those. Devices are told apart by their errors' standard names, and a
  capture the operating system refused by Chromium's "Permission denied by
  system"; a closed screen picker says nothing. WebKit also says
  NotAllowedError for a mic it has lost track of (on iOS, one that isn't
  the audio route's input), told apart by its message (`deviceLost` in
  `media.ts`), so it isn't called blocked; `getMic` and `getCamera` fall
  back to the default for it, and for a picked device that's gone. On iOS
  a real block points at Settings, since Safari has no icon in its
  address bar for it. The transport says what
  failed (a publish, pulls that keep failing, anything else) and recovers
  from the rest without a word: the session not being up, and
  negotiations that fail halfway, which replace the connection.
- `src/client/studio-audio.ts` — studio audio, the mic's menu's one
  item: the captured mic through GTCRN, a small speech-enhancement model
  (MIT), in an AudioWorklet from `@sapphi-red/web-noise-suppressor`
  (MIT), on top of the browser's own processing, which stays on. It beats
  RNNoise clearly at about its cost, but works at 16 kHz, so the call
  hears nothing above 8 kHz while it's on; hence it can be turned off. It starts on, and a choice is remembered in
  `localStorage`. The controller swaps the treated track in with
  `replaceTrack`, no negotiation, and swaps the capture back, with a
  notice, if the chain won't start or its context stops (iOS takes it
  for a phone call), so a failure never sends silence. Every change to
  what the mic sends (a device switch, the default followed, studio audio
  on or off) runs through one queue in the controller, each finding the
  mic the one before left. Muting disables both tracks. The library and
  its model load only when it's first turned on.
- `src/client/media.ts`, `src/shared/camera-shape.ts` — capture. Every
  camera is sent in one shape (`SHAPE`, 32:27): 27:32 held upright and
  32:27 on its side, so no tile stands taller or wider than the rest. It's
  a phone's upright 9:16 frame less its top third, which is what an
  upright frame loses; a laptop's 16:9 loses its sides evenly. It's
  cropped where it's captured (`cropToShape`), so what's dropped is never
  encoded or sent, and the preview and the peek show what's sent: through
  a canvas drawn from a `<video>`, the one place iOS hands over the frame
  already upright.
- `src/client/stats.ts` — C-6's numbers from `getStats()`, as deltas.
- `src/client/gate.ts`, `components/Home.svelte` — the beta's password
  gate on the home page: its field sits over the one button there, which
  answers it and opens the call in one press, and goes once this browser
  has given it. Making a call needs it; a call's link opens without it,
  so guests don't. It's client-side only: the
  bundle carries the password's SHA-256, and a right answer is remembered
  in `localStorage`. It keeps a casual visitor from starting calls and
  nothing more, since the Worker's routes (room creation included) don't
  check it. With no sign-in offered, it's the only thing in front of
  making a call. Change the password by replacing the hash.
- `src/client/pages/`, `layouts/Page.astro` — the static Astro site the
  Worker serves, every page drawn in the site's `Shell.astro` under its
  `PageSky` (the sky for now where the reader is), with no router, since a
  call must end with its page: home (`index.astro`, behind the gate), the room
  (`room.astro`) and a 404.
  Rooms have random slugs, so there's one room page, which
  `public/_redirects` serves at every `/r/<slug>` with the address kept
  (a 200 rewrite at Cloudflare's asset layer, which doesn't run the
  Worker) and the page reads the slug from it. Astro's dev server doesn't
  read `_redirects`, so `astro.config.mjs` repeats the rule for it. Every
  page is a Svelte island rendered only in the browser (`client:only`),
  since it all needs the camera, `localStorage` or the API.
- `src/client/components/` — the Svelte components. `Room.svelte` runs a
  room from pre-join (`PreJoin.svelte`, C-1) to the call
  (`CallView.svelte`) to how it ended. `CallView` follows the
  controller's snapshot through `createSubscriber`. "Reconnecting…" and
  notices are toasts (`Toast.svelte`) over the right end of the controls:
  they slide in from the right, and go by their close button, a swipe to
  the right or, for a notice, after a few seconds, though not while the
  pointer is over one. An error's offers "Debug message", which copies its
  debug text. A notice carries an id, so a toast on its way out can't
  dismiss a newer one. It shows the others
  only, never the reader's own tile, each in a panel of the stage
  (`src/shared/mosaic.ts`): two split it in halves, side by side on a
  wide window and stacked on a phone held upright, four take a quarter
  each. The panels are one grid with as many columns as every row's count
  divides, so a panel moving rows as people join and leave keeps its
  element and its video. On a phone held upright no row is under 9rem
  and no more than two share one, past which the stage scrolls. Alone,
  a word that the call is waiting for others. There's no top bar: the call's state
  floats over the top in chips while it applies, and the controls are
  icons in one bar at the foot (`button-icon`), each named by its title
  and label: a device turned off and Leave have their icon red and no
  more, Leave filling red only under the pointer (`button-leave`), and
  for the host Leave asks whether to end the call for everyone. Leave's icon is Tabler's
  door-exit (`DoorExit.svelte`, with its MIT notice). A tile
  (`Tile.svelte`) is its person's panel, painted with the sky over them
  now, from their place in the roster (apps/web's `lib/sky.ts`: its
  ground, glow, sun and stars, the stars' drawing copied from
  `Sky.svelte`, but not its clouds, which would mostly drift behind the
  picture), or plain paper where they couldn't be placed. Their camera
  is inset in it with a margin of sky all round, and under the camera a
  band on that sky gives their name, city and Horizon Time there, with
  the site's sun-circuit glyph (`SunCircuit.svelte`). The picture takes
  its camera's shape, never cropped, as large as the panel allows less
  its margin and the band (the panel is a size container, and the margin
  and band are reckoned in `mosaic.ts` as in the tile, so the layout's
  choice of rows matches what's drawn), and the sky fills the rest.
  Thumbnails under a shared screen (`SharedScreen.svelte`, drawn at its
  own shape) get a thin frame of that sky instead and the words on the
  picture. A tile keeps its initial until its track's first frame plays,
  rather than showing a black picture while the pull's media and first
  keyframe arrive. One clock in `CallView` repaints them as the readings change; it reads only where the others are, kept while unchanged (`client/stable.ts`), since the snapshot is replaced on every change in the call, the speaker's several times a second.
  The reader's own Horizon Time, from their own place in the roster (the
  one the others paint their panel from), stands on the stage at the
  controls' right, beside the chat's button, or on a line of its own above
  their right end under 48rem, where the controls leave no room beside them.
  Behind the call, in the gaps between panels and under the controls, is
  no sky but a neutral stage, a charcoal with the sky's paper grain: the
  reader's own sky there would hide any panel whose sky matched it, a day
  panel on a day page or a night one on a night page. While `CallView`
  is mounted it claims the stage (`call-stage.svelte.ts`), and the page's
  sky island (`CallSky.svelte`) unmounts the site's sky for it and sets
  the page in the dark scheme the stage needs, which the sky sets
  everywhere else, and gives the stage's colour to the root's background
  and a `theme-color`, so Safari's bars and overscroll match it (Safari 26
  tints its bars from the page's background and ignores `theme-color`); the sky and its scheme come back when the call ends.
  Tiles report their picture's size and visibility,
  which drive the layer each pulls; hidden tiles pull no video. A tile's observers key
  on the participant's id, not the participant, since every snapshot
  brings new participant objects. The caller's own camera is no tile but
  a bare picture over the stage's top right, unframed since it isn't
  someone else's sky, shaped to the camera and mirrored, which stays
  hidden until "Peek self" shows it for 5 s, fade included, alone or
  not. Peek self is in the camera's menu, which rises over the camera from the caret
  joined to its left, or while the pointer is over it; it rises over a
  panel, whose sky can be as pale as glass, so it's backed nearly opaque
  (`button-float`). The mic has a menu drawn the same way, holding
  studio audio as a named switch (`button-float-switch`) that says On or
  Off, green or hollow, whenever the menu is open. The chat is a panel beside the stage, except on a
  phone (under 640 px), where it's the whole screen over the call, open or
  closed and never a card half over the panels. The call behind it is
  blurred as elements (`frosted`) under a tint (`chat-sheet`), not through
  a `backdrop-filter`, which fills its own edges from themselves and left
  a strip down the screen's side sharp. Safari draws no fixed page under its own
  bars (the status bar, the address bar, and the bar over the keyboard,
  none of which a page can hide), only the page's canvas, the stage's
  charcoal (`STAGE` in `call-stage.svelte.ts`), so the chat fades into
  that charcoal at its top and foot rather than meeting it at an edge.
  The call is fixed to the window, and the page doesn't scroll while it's
  on (only the panels' grid does, past what a phone fits). A phone's
  keyboard doesn't resize the page in Safari but pans it up to the
  focused field, so the call reads the visual viewport
  (`visual-viewport.svelte.ts`) and moves down by as much, staying where
  it was on the screen, while the chat takes the height above the
  keyboard; it ignores the visual viewport under a pinch zoom, which the
  keyboard never makes. No field's text is under 16px on a touch screen
  (`styles.css`), since iOS Safari zooms in on a smaller one when it's
  focused and stays zoomed, which cut off the panels' sides. Host controls sit at a tile's top left, out
  from under it.
  Pages are set in `PageColumn.svelte`,
  after the site's `SitePage.astro`; the pre-join screen has no card:
  a list of glass rows (`device-row`), standing on the sky by
  themselves. Devices are asked for one at a time: the mic's row is a
  request first, the camera's appears once the browser has answered for
  the mic either way, and the speaker's test and Join once it has answered
  for the camera. A request row says only what it asks, with no line
  beneath. Join shows from the start only when the call can't be
  joined, saying why. Each row's icon is a segment at its left edge
  (`device-icon`); a granted device's row shares itself between that
  segment, now its toggle, and its picker (`DevicePicker.svelte`), which
  names the device: a device on is lit, one waiting on the browser spins,
  and one the browser refused is red. The picker is no native select but
  a button opening a glass menu, a popover in the top layer, since the
  row clips its contents and its backdrop blur would contain anything
  fixed inside it; while open, the menu follows the row every frame,
  because the column re-centres as rows unfold. The camera's preview unfolds beneath the
  rows once the browser has given the camera, never empty under a
  prompt, and opens from its middle at the first frame (`iris`); the
  mic's level fills its toggle. Nothing asks for the camera or the mic
  until its row is pressed, so the page opens with no permission prompt,
  except a device the Permissions API calls granted, which opens by
  itself. Not in Gecko (`grantIsSilent`): Firefox and its forks report
  a remembered "Always Ask" as granted, and opening it would prompt. Join waits for a device asked for and not yet
  answered, and joins without any refused or turned off since, which is
  how C-1's "join without devices" is met: both must be answered, but
  either answer will do. The call's link is shared with
  the site's `ShareButton`.
- `src/client/styles.css` — the Tailwind entry: it imports the site's
  (`styles/global.css`), names the site's components drawn here as
  `@source`, and adds the call's buttons, glass rounded rectangles over
  the sky (`button-main`, `button-secondary`, `button-icon`,
  `button-leave`), each moving by the site's `button-press`. The call's own screen (`CallView`) sets its type
  a size up from the site's with `call-type`, which scales every `text-*`
  step under it by `--call-text-scale`; the tile's band
  (`BAND_HEIGHT` in `shared/mosaic.ts`) is sized for it. The call's
  bar has no surface behind it: its buttons stand on the call's stage, as
  the pre-join's rows stand on the sky. Components are written in utilities, as the site's
  are; Prettier sorts their classes against this file. The browser tests
  find tiles and the error banner by `data-tile` and `data-banner`, not
  by class.

## Where this departs from the spec

- **No speaker view, and no tile of your own.** F-2's grid stays; the
  speaker view and the button that switched to it are gone, as is the
  People panel (mute is on each tile). H-1's lock and H-3's remove have
  no button for now, though the room and the controller still carry
  them, and a locked call still shows its Locked pill. A shared screen still gets the large view with everyone in a
  strip under it. The `f` layer the featured tile pulled now goes to any
  tile large enough for it, as many as the downlink budget in
  `layers.ts` allows. You see yourself before joining, and in the call only when you
  peek.
- **Everyone's rough place is shown to the call**, as the sky round their
  tile and the city in its band, from Cloudflare's IP geolocation, said
  under Join. The spec has no such feature, and its privacy notice
  (which isn't built yet) should name it.
- **Reconnect replaces the connection instead of restarting ICE.**
  Cloudflare documents replacing a failed session (a new session,
  everything republished and resubscribed) and documents nothing about ICE
  restarts against its SFU, so `CallTransport.restart` does that. It
  costs a renegotiation, and the 30 s grace period keeps the seat while
  it happens.
- **Join tokens are single-use**, with a resume secret for reconnects. The
  spec's 10-minute token alone would let a copied token seat a second
  person.
- **Hosts don't sign in.** The spec has the host sign in before New
  call. Here the home page offers no sign-in, the host giving a name on
  the pre-join as a guest does, and the password gate is what stands in
  front of making a call, so the service runs with no OAuth provider
  configured. The Worker still has its sign-in routes (`auth.ts`), with
  nothing on the page leading to them. A signed-out host's rooms belong to its guest cookie, so it's
  host only in that browser, and the 20-rooms-an-hour limit counts per
  cookie, which clearing cookies resets.

## Not built yet

End-to-end encryption behind its flag; the dashboards and alerts in
Observability; the time-to-first-video event (N-3); Economy's 15 fps cap
on the publisher; switching a running call's profile when the budget
crosses 80% (the spec only asks this of new calls, and the `profile`
message exists for it); the 12-client load test, network impairment and
device-matrix runs in the test plan, which need the real SFU.

## Assumptions to check against the real SFU

The fake in `test/fake-sfu.mjs` follows the API reference, but these
aren't stated there and need a call on real Realtime to settle:

- A subscriber whose preferred RID was paused and fell back through
  `ridNotAvailable` gets the preferred one again when the publisher
  resumes it.
- `tracks/update` with a `simulcast` object: whether omitted fields keep
  their values or reset. `setLayers` sends the whole object either way.
- What `tracks/new` returns when every remote track in it fails: the
  client copes with an offer or without one.

Settled: usage past 1,000 GB a month is billed, at $0.05 a GB, to the card
Cloudflare requires before it activates Realtime (the spec's open question).
The 900 GB guard only refuses new calls, on a count clients report.

## Testing

- `test/*.test.ts` (`test`) — the shared rules under Node.
- `typecheck` runs `astro check` for the `.astro` files and
  `svelte-check` for the `.svelte` ones: `astro check` passes a `.svelte`
  file with a type error in it.
- `test/worker.mjs` (`test:worker`) — the Worker and both Durable Objects
  under `wrangler dev` (workerd), driven over HTTP and WebSockets, against
  `test/fake-sfu.mjs`. It covers sign-in, the location route, the cap with two people racing
  for the last seat, lock, mute, remove (with the forced SFU closes), end,
  resume, single-use tokens, chat, the token rate limit, and what happens
  when someone is removed, or two people share a screen, while the SFU is
  still answering (`sfu.hooks.intercept` holds or replaces its answers).
  `test/harness.mjs` starts the stack for it and for the browser test.
- `test/e2e.mjs` (`test:e2e`) — the built client in Chromium with fake
  devices. The fake SFU answers a browser's offer with SDP made from it,
  so publishing runs for real: simulcast in the offer, `usedtx=1` in the
  applied answer, paused layers, a negotiated unpublish, and recovery from
  a refused publish, a dropped socket and a refused pull. The fake can't
  make offers a browser would accept for subscriptions, so receiving media
  isn't covered; neither is ICE, which never connects.

- `test/live.mjs` (`test:live`) — up to three Chromium browsers in a call
  through Cloudflare's SFU, on the credentials in `.dev.vars`: media
  arriving in both directions, the layer each view pulls, a camera turned
  off and on, a replaced connection, removal. It uses real traffic, so CI
  doesn't run it.

For real cameras, run `pnpm --filter @horizon-time/call dev` with the same
credentials and join from two browsers. After changing `transport.ts` or anything about subscriptions, do that
before merging.
