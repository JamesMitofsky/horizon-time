# Video calling web app — beta specification

Dec 13, 2026 · @James Mitofsky

## Overview and goals

The beta is a browser-based group video call for up to 12 people in one room, built on WebRTC with a Selective Forwarding Unit (SFU) media server. Every participant sends one stream up and receives up to 11 streams down, and the server forwards packets without decoding them. The beta must cost $0 a month to run, so every component sits on a free tier.

Beta goals:

- **Reliable 12-person calls.** A full room holds for 60+ minutes with no participant dropped by the server and audio that stays intelligible on a 5 Mbps down / 1.5 Mbps up connection.
- **Zero-install join.** A link opens the call in a current desktop or mobile browser, with no account required for guests.
- **Learn before scaling.** Collect enough quality telemetry (packet loss, jitter, freeze counts, bitrate) to decide the post-beta architecture from data instead of guesses.

Non-goal for the beta: rooms larger than 12. The design keeps a path open to larger rooms (simulcast, multi-node SFU), but nothing is built or tested beyond 12.

## Beta scope

The beta ships the core call loop (create, join, talk, share screen, leave) and nothing that depends on storing media. Recording, transcription and dial-in all need extra server components, so they wait until the core loop is proven.

| Area          | In beta                                                           | Deferred                                            |
| ------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| Room size     | Up to 12 participants with camera and mic on                      | Larger rooms, webinar or broadcast mode             |
| Media         | Audio, camera video, one screen share at a time                   | Multiple simultaneous screen shares                 |
| Join          | Shareable link, optional guest name, pre-join device check        | Calendar integration, scheduled meetings            |
| Accounts      | Host sign-in (GitHub or Google OAuth)                             | Teams, orgs, admin console                          |
| In-call       | Mute, camera toggle, grid and speaker views, text chat            | Reactions, breakout rooms, whiteboard               |
| Host controls | Lock room, mute or remove a participant, end call for all         | Waiting room with per-person admit, co-hosts        |
| Platforms     | Desktop Chrome, Edge, Firefox, Safari; iOS Safari; Android Chrome | Native mobile and desktop apps                      |
| Storage       | None (no media is written to disk)                                | Cloud recording, transcripts                        |
| Privacy       | Transport encryption (DTLS-SRTP)                                  | End-to-end encryption, behind a flag (see Security) |

## User flows and functional requirements

Four flows cover the beta: a host creates a room, a guest joins by link, everyone talks, and someone ends the call. Each requirement below has an ID so tests and tickets can point at it.

### Create a room

1. Host signs in and clicks New call.
2. Server creates a room record with an unguessable slug (at least 128 bits of entropy) and returns a shareable URL.
3. Host lands on the pre-join screen for that room.

### Join a room

1. Guest opens the link. If not signed in, they enter a display name.
2. Pre-join screen asks for camera and mic permission, shows a self-preview and a mic level meter, and lets the user pick devices.
3. Client asks the Worker for a short-lived join token, then opens signaling to the room and connects media to the SFU.
4. If the room is full (12 participants) or locked, the guest sees a clear message instead of a spinner.

### In call

| ID  | Requirement                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------- |
| F-1 | Mute and unmute mic; turn camera on and off. State is visible to everyone within 500 ms.                                  |
| F-2 | Grid view shows up to 12 tiles; speaker view shows the active speaker large and others in a strip.                        |
| F-3 | Active-speaker indicator on the speaking tile, driven by the audio levels each browser reads from the tracks it receives. |
| F-4 | Screen share: one sharer at a time, shown as the main tile for all participants.                                          |
| F-5 | Text chat with messages for the session only (not persisted after the call ends).                                         |
| F-6 | Withdrawn: raise hand was cut from the beta.                                                                              |
| F-7 | Switch camera, mic or speaker mid-call without rejoining.                                                                 |
| F-8 | Network quality indicator per participant (good, fair, poor).                                                             |
| F-9 | Automatic reconnect after a network change (Wi-Fi to cellular) without user action, for gaps up to 30 s.                  |

### Host controls

| ID  | Requirement                                                                                |
| --- | ------------------------------------------------------------------------------------------ |
| H-1 | Lock room so no new participants can join.                                                 |
| H-2 | Mute a participant's mic (they can unmute themselves).                                     |
| H-3 | Remove a participant; the room closes their SFU tracks and blocks rejoin for that session. |
| H-4 | End call for everyone.                                                                     |

### Leave and end

A participant who leaves is removed from every grid within 2 s. The room closes 5 minutes after the last participant leaves, and the slug stays valid for 30 days so the link can be reused.

## Media architecture

The beta uses an SFU, because peer-to-peer mesh breaks well before 12 people and an MCU costs far more CPU for no benefit at this size. The deciding constraint is the sender's uplink and encoder: in a mesh, every participant encodes and uploads a separate copy of their video for each of the other 11.

| Topology   | Each client uploads           | Each client downloads                     | Server work                              | Verdict at 12 people                            |
| ---------- | ----------------------------- | ----------------------------------------- | ---------------------------------------- | ----------------------------------------------- |
| Mesh (P2P) | 11 encoded streams            | 11 streams                                | None for media                           | Not viable: 11 parallel encoders and 11x uplink |
| SFU        | 1 stream (3 simulcast layers) | Up to 11 streams, layer chosen per viewer | Forwards packets, no decoding            | Chosen                                          |
| MCU        | 1 stream                      | 1 composited stream                       | Decodes 12, mixes, re-encodes per layout | Too costly; fixed layouts                       |

On mesh limits, Tsahi Levent-Levi notes that many laptops can run only about 3 to 4 hardware-encoded streams at once, which caps outgoing mesh video at roughly 300 kbps per peer and makes a media server the better choice from 3 users up ([BlogGeek.me](https://bloggeek.me/webrtc-p2p-mesh/)).

### How the SFU keeps 12 streams affordable

- **Simulcast.** Each camera publishes three encodings through `sendEncodings`: `f` (the camera's own size, 1080p on computers and 720p on phones), `h` (half) and `q` (a quarter). The SFU forwards the RID each subscriber asks for and drops to a lower one when that subscriber's bandwidth falls ([Cloudflare simulcast docs](https://developers.cloudflare.com/realtime/sfu/simulcast/)).
- **Layer selection (built by us).** The client picks a RID per tile from its rendered size: measured in device pixels, a picture up to 480 px on its long side gets `q`, up to 960 px `h`, and anything larger `f`, within a 4.5 Mbps downlink budget that steps the largest layers down first.
- **Encoding pause (built by us).** The room Durable Object tracks which RIDs anyone is pulling and tells each publisher to deactivate unused encodings, which saves the sender's CPU and uplink.
- **Visibility.** Hidden or off-screen tiles stop pulling video; audio continues.
- **Audio.** Opus with DTX (no packets during silence).

### Bandwidth budget per participant

These are planning assumptions, to be replaced with measured numbers from the load test (see Testing). Assumed layer bitrates (the publisher's caps): `f` 2.5 Mbps, `h` 800 kbps, `q` 250 kbps, audio 32 kbps. The tables below still show the earlier 720p plan (1.7 Mbps, 450 kbps, 150 kbps) and need remeasuring; the client's 4.5 Mbps downlink budget bounds the grid either way.

| View                | Upload                              | Download             | Notes                                                   |
| ------------------- | ----------------------------------- | -------------------- | ------------------------------------------------------- |
| Grid, 12 tiles      | about 0.65 Mbps                     | about 3.7 Mbps       | 11 tiles at mid or low layer; dynacast pauses 720p      |
| Speaker view        | about 2.3 Mbps                      | about 3.6 Mbps       | 1 large tile at 720p, 10 thumbnails at 180p             |
| Screen share active | plus 1.5 to 2.5 Mbps for the sharer | plus 1.5 to 2.5 Mbps | Share sent at native resolution, low frame rate (5 fps) |

The minimum supported connection is therefore 5 Mbps down and 1.5 Mbps up, matching the beta goal. Below that, the client drops to audio plus low-layer video for the active speaker only.

### Server load per full room

A full room sends about 12 x 3.7 = 44 Mbps out of the SFU and takes at most 28 Mbps in (every layer of every camera), which is about 20 GB of egress per room-hour. On Cloudflare only that egress is metered and there is no SFU CPU to size. On the Oracle fallback, a 2-OCPU Arm VM must be load-tested before promising more than a few concurrent full rooms.

## System architecture

The system has two planes: your signaling code on Cloudflare Workers, which decides who may join and wires up tracks, and Cloudflare's SFU, which carries all audio and video. Media never passes through your code, so the code stays well inside the free request limits.

&#91;embedded content: system architecture · 5 components\]

The browser fetches a join token over HTTPS, then does all signaling over one WebSocket to its room's Durable Object. Media goes straight to the SFU, or through TURN when UDP is blocked.

### Join sequence

1. Client requests a token from the Worker (`POST /rooms/:slug/token`) with its OAuth session or a guest name.
2. Worker checks that the room exists, is not locked, has fewer than 12 participants and that the month's egress budget has room. It then signs a JWT (identity, room, role; 10-minute TTL) and fetches short-lived TURN credentials.
3. Client opens a WebSocket to the room's Durable Object with that token.
4. Client creates its `RTCPeerConnection`, adds camera and mic with three simulcast encodings, and sends the SDP offer over the WebSocket. The room object calls the SFU API to create a session and publish the tracks, then returns the SDP answer.
5. The room object tells everyone about the new tracks. Each client asks for the tracks it needs, with a preferred RID per tile, and the room object calls the SFU API to add them to that client's session.
6. On leave, disconnect or removal, the room object closes that session's tracks and tells the others.

The 12-person cap is enforced inside the room's Durable Object, which processes one request at a time, so two people joining at the same moment cannot push the room to 13.

## Media server choice

Recommendation: build the beta on Cloudflare Realtime's SFU and write the room layer yourself on Cloudflare Workers and Durable Objects, so the whole stack runs on free tiers. If usage outgrows Cloudflare's free allowance, the fallback is a self-hosted SFU on Oracle Cloud's Always Free VM.

Building at a lower level does not lower the cost by itself. LiveKit, mediasoup and Janus are all free software; what costs money is the server and the video bandwidth leaving it. Lower-level work pays off here because it unlocks Cloudflare's SFU, a bare media relay with a large free allowance and no room logic, signaling or SDK on top.

| Option                                                                                                                  | Monthly cost                       | Free allowance                                    | What you build                                                                    | Main risk                                               |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [Cloudflare Realtime SFU](https://developers.cloudflare.com/realtime/sfu/pricing/) + Workers (chosen)                   | $0 within allowance, then $0.05/GB | 1,000 GB egress per month, shared by SFU and TURN | Signaling, room state, track discovery, layer selection, reconnect, host controls | Allowance covers about 50 full room-hours               |
| Self-hosted LiveKit or mediasoup on [Oracle Always Free](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm) | $0                                 | 10 TB egress per month; 2 Arm OCPUs, 12 GB RAM    | With LiveKit: signaling app only. With mediasoup: SFU glue as well                | Idle reclamation; limits changed without notice in 2026 |
| [LiveKit Cloud Build](https://docs.livekit.io/deploy/admin/quotas-and-limits/)                                          | $0                                 | 5,000 minutes, 50 GB downstream, hard cap         | App server, UI                                                                    | 50 GB is about 2.5 full room-hours; development only    |

### Why Cloudflare first

- **Free where it matters.** Only traffic from Cloudflare to clients is metered; uploads into the SFU are free, and TURN relayed into the SFU is not charged twice.
- **Simulcast is supported.** Publishers send RID-tagged encodings, each subscriber requests a preferred RID, and the SFU falls back to lower layers under bandwidth pressure ([simulcast docs](https://developers.cloudflare.com/realtime/sfu/simulcast/)).
- **Nothing to operate.** No VM to patch or keep alive, global anycast entry points, and a free `workers.dev` hostname with TLS, so no domain is required.
- **Working references.** Cloudflare's [video-room example](https://developers.cloudflare.com/realtime/sfu/examples/video-room/) (marked experimental) and the open-source [Orange Meets](https://github.com/cloudflare/orange) app both use Workers and Durable Objects for signaling over this SFU.

### What you build that LiveKit would have provided

1. **Rooms.** The SFU only knows sessions and tracks. One Durable Object per room owns membership, the track list, permissions, reconnect state and cleanup.
2. **Layer selection.** Each client requests the RID that fits each tile's rendered size.
3. **Encoding pause** (LiveKit calls this dynacast). The room tells publishers which encodings nobody pulls, and they deactivate them with `RTCRtpSender.setParameters()`.
4. **Active speaker.** Receivers read audio levels from `RTCRtpReceiver.getSynchronizationSources()` instead of a server feed.
5. **Reconnect.** ICE restart on network change, and re-pulling tracks after a session is lost.

Keep all SFU calls behind one internal `MediaTransport` interface in the client and the room Durable Object. A move to the Oracle fallback is then a new adapter, not a rewrite.

### Why Oracle is the fallback, not the first choice

Its 10 TB of free egress is ten times Cloudflare's, but the platform is less predictable. Oracle halved the Always Free Arm allowance to 2 OCPUs and 12 GB, effective June 15, 2026, with no public announcement ([InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)). It may also reclaim an instance whose 95th-percentile CPU, network and memory use all stay under 20% for 7 days, which describes a beta server used a few times a week. Upgrading to Pay As You Go keeps Always Free resources free and avoids that risk, but needs a card and removes the hard $0 guarantee. It also needs a domain for TLS and TURN.

Switch rule: stay on Cloudflare while projected egress stays under 900 GB a month. If the beta needs more and must stay at $0, move the SFU to self-hosted LiveKit on Oracle.

## Network traversal (STUN and TURN)

TURN over TLS on port 443 is still required, because without it users on corporate and hotel networks cannot connect. On Cloudflare it comes from the same free allowance as the SFU. Each client connects only to Cloudflare's nearest anycast location, never to another peer, so ordinary home NATs work without a relay. What still fails is networks that block UDP or allow only web traffic.

How often a relay is needed: aggregated callstats.io data published on webrtcHacks found that 22% of conferences needed some kind of TURN relay ([webrtcHacks](https://webrtchacks.com/?p=2560)). That figure covers peer-to-peer calls, so the share for an SFU should be lower; the beta will measure it directly (see Observability).

### Connection fallback order

1. **UDP direct to the SFU** at Cloudflare's nearest location (best latency).
2. **TURN over UDP or TCP** through Cloudflare TURN when direct UDP fails.
3. **TURN over TLS on 443** for networks that allow only HTTPS.

### Requirements

- The Worker issues short-lived TURN credentials to each participant at join. The TURN API key stays in the Worker.
- Relayed traffic is billed once: Cloudflare does not charge for traffic between its TURN and its SFU ([TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)), so a relayed participant costs about the same allowance as a direct one.
- Record the selected ICE candidate type (host, srflx, relay) and transport (UDP, TCP, TLS) for every participant session.
- Oracle fallback only: run LiveKit's embedded TURN with TLS on port 443, which needs a domain and a CA-signed certificate (Let's Encrypt is free).

## Client requirements

The client is a static Astro site in TypeScript with Svelte for the UI, calling the browser's WebRTC APIs directly with no vendor SDK. A thin internal `MediaTransport` module owns the peer connection and talks to the room over the signaling WebSocket, so the UI never depends on Cloudflare's API shape. The client supports the latest two major versions of each browser below and shows an unsupported-browser page, not a broken call, everywhere else.

| Platform              | Browsers                                                    | Notes                                                                            |
| --------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| macOS, Windows, Linux | Chrome, Edge, Firefox, Safari (macOS)                       | Full feature set including screen share                                          |
| iOS and iPadOS        | Safari, plus any iOS browser (they share the WebKit engine) | No screen share from mobile browsers; camera pauses when the app is backgrounded |
| Android               | Chrome                                                      | Screen share not offered in beta                                                 |

### Media settings

- Camera captured at 1080p (720p on phones), 30 fps, published as three simulcast encodings (`f`, `h`, `q`); encodings nobody pulls are paused.
- Video codec VP8 by default for the widest simulcast support; confirm it against Realtime's supported-codec list. Evaluate H.264 for battery life on iOS during the beta.
- Opus audio with echo cancellation, noise suppression and auto gain on; DTX on.
- Screen share captured at native resolution and 5 fps, hinted as detail so congestion drops frames rather than resolution.
- Quality profile (Standard, Economy, Audio-first; see Deployment and cost) set by the room and applied to every tile request.

### Behavior requirements

| ID  | Requirement                                                                                                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| C-1 | Pre-join screen tests camera, mic and speaker, and blocks Join until permission is granted or the user chooses to join without devices.             |
| C-2 | Handles browser autoplay rules: if audio playback is blocked, show a "Click to enable audio" banner instead of failing silently (common on Safari). |
| C-3 | Follows device changes: plugging in a headset switches audio if the user chose "system default".                                                    |
| C-4 | Shows reconnecting state within 1 s of losing the connection and recovers without a page reload.                                                    |
| C-5 | Grid layout reflows for 1 to 12 tiles and for portrait mobile screens; tiles off-screen or hidden get no video.                                     |
| C-6 | Sends client quality stats (RTT, jitter, packet loss, frames decoded and dropped, freeze count) over the signaling WebSocket every 30 s, batched.   |
| C-7 | Works with CPU throttled to a mid-range laptop: a 12-person grid uses under 60% of a 4-core laptop CPU.                                             |

## Non-functional requirements

The beta's targets are set for a full 12-person room on the minimum connection (5 Mbps down, 1.5 Mbps up). Every target is measured from client stats or server metrics, not judged by eye.

| ID   | Area                 | Target                                                                                                          | Measured by                                                                              |
| ---- | -------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| N-1  | Capacity             | 12 participants per room, all with camera and mic on                                                            | Load test                                                                                |
| N-2  | Concurrency          | 3 simultaneous full rooms (36 participants), verified by load test; beyond that, the egress budget is the limit | Load test                                                                                |
| N-3  | Join time            | p95 under 3 s from clicking Join to first remote video                                                          | Client timing event                                                                      |
| N-4  | Mouth-to-ear latency | Under 250 ms one way within one region; under 400 ms across continents                                          | Server RTT plus jitter buffer stats                                                      |
| N-5  | Audio quality        | Under 1% of participant-minutes with audio concealment above 5%                                                 | Client stats (concealed samples)                                                         |
| N-6  | Video quality        | Under 2 freezes per participant-hour in grid view                                                               | Client stats (freeze count)                                                              |
| N-7  | Connection success   | 99% of join attempts connect, including restrictive networks via TURN/TLS                                       | Join events vs connected events                                                          |
| N-8  | Reconnect            | 95% of network drops under 30 s recover without rejoin                                                          | Client reconnect events                                                                  |
| N-9  | Availability         | 99% monthly for sign-in and joins, best effort: free tiers carry no SLA                                         | Uptime probe every 60 s                                                                  |
| N-10 | Graceful degradation | Under packet loss up to 10%, audio stays intelligible; video drops layers before freezing                       | Network emulation test                                                                   |
| N-11 | Cost                 | $0 per month; SFU and TURN egress stays under a 900 GB monthly budget                                           | Budget counter in the room Durable Object, checked weekly against Cloudflare's dashboard |

Audio wins every trade-off: when bandwidth falls, the client and SFU drop video layers, then pause non-speaker video, before touching audio.

## Security and privacy

All media is encrypted in transit by default, but the SFU can see decrypted media unless end-to-end encryption (E2EE) is turned on. WebRTC mandates DTLS-SRTP between each client and the SFU, so the hop from browser to server is always encrypted. The SFU terminates that encryption to forward packets, which is the gap E2EE closes.

### Access control

- **Join tokens.** The Worker mints a short-lived JWT per participant (TTL 10 minutes to join) that names one room, one identity and that participant's permissions (publish, subscribe, publish data, admin). The SFU API secret never reaches the browser.
- **Room links.** Slugs carry at least 128 bits of randomness. A locked room rejects new tokens even when the link is valid.
- **Host actions** (mute, remove, end) go through the room Durable Object, which checks the caller is the host, then signals the target client or closes its tracks through the SFU API.
- **Abuse limits.** Rate-limit room creation (20 per host per hour) and token requests (30 per IP per minute).

### End-to-end encryption (beta flag)

E2EE is built behind a per-room flag and off by default, because it blocks future server-side recording and transcription. Browsers now expose the standard API for it: `RTCRtpScriptTransform`, which lets a worker transform encoded frames, has been Baseline across current browsers since October 2025 ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpScriptTransform)). With no vendor SDK, the beta writes its own frame-encryption worker (AES-GCM per frame via WebCrypto). Cloudflare's open-source Orange Meets runs E2EE over the same SFU using the MLS protocol for group key agreement, and is the reference for a stronger later design ([Cloudflare blog](https://blog.cloudflare.com/orange-me2eets-we-made-an-end-to-end-encrypted-video-calling-app-and-it-was/)).

- Beta design: a per-call random key, delivered to participants inside the room link fragment (after `#`, so it never reaches the server).
- Signaling and participant metadata stay readable by the server even with E2EE on; the UI must not claim otherwise.
- E2EE costs client CPU for every frame sent and received, so C-7 (CPU budget) is retested with E2EE on.

### Data handling

- No audio or video is written to disk anywhere in the beta.
- Chat lives only for the session and is dropped when the room closes.
- Telemetry stores participant IDs, timestamps and network stats, not names or media. Retention: 90 days.
- Privacy notice states what is collected, and beta testers accept it at first sign-in.

## Observability and testing

The beta is instrumented so that every complaint ("I froze", "I couldn't join") can be traced to a participant session and its network stats. Synthetic load tests run before each release, and real-device tests run before the first beta invite.

### What is collected

- **Per participant session:** join and leave times, time to first video, ICE candidate type and transport, reconnect events, and the C-6 stats every 30 s.
- **Per room:** peak participants, duration, SFU node, total egress bytes.
- **Server:** Workers and Durable Objects analytics (requests, errors, CPU time), Realtime usage from the Cloudflare dashboard, and the monthly egress counter.
- **Dashboards:** join success rate, p95 join time, freeze rate, audio concealment rate, relay share, all split by browser and OS.
- **Alerts:** join success under 97% over 15 minutes; egress counter past 80% of the monthly budget; any Worker or Durable Object request-limit error; any 5xx spike on token issuance.

### Test plan

| Test                 | How                                                                                                                                                                         | Pass criteria                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Room capacity        | 12 headless Chrome clients with fake camera and mic (Playwright, `--use-fake-device-for-media-stream`) in one room, then 3 rooms in parallel; 10-minute runs to save egress | N-1 and N-2 hold; no Worker or Durable Object limit errors                      |
| Bandwidth budget     | Real browsers in a 12-person grid and speaker view, reading `getStats()`, once per quality profile                                                                          | Measured up and down within 20% of the budget tables, or the tables are updated |
| Network impairment   | Linux `tc netem` on test clients: 5% and 10% loss, 150 ms added delay, 1.5 Mbps uplink cap                                                                                  | N-10 holds; the SFU drops subscribers to lower RIDs                             |
| Restrictive networks | Block all UDP, then allow only TCP 443                                                                                                                                      | Join succeeds through TURN, then TURN/TLS (N-7)                                 |
| Network switch       | Toggle Wi-Fi to cellular on a phone mid-call                                                                                                                                | Recovers through ICE restart without rejoin within 30 s (N-8)                   |
| Device matrix        | Manual 12-person call across every row of the platform table                                                                                                                | No blocking bugs; autoplay banner appears where expected                        |
| Long call            | Full room for 60 minutes, once per release candidate (about 20 GB of allowance)                                                                                             | No memory growth over 20% on clients; no participant dropped                    |
| Budget guard         | Set the counter near the limit in staging                                                                                                                                   | New calls refused with a clear message; running calls continue                  |
| Security             | Expired, tampered and wrong-room tokens; removed participant rejoining                                                                                                      | All rejected                                                                    |

## Deployment and cost

The beta runs at $0 a month, and the code enforces it: every component sits on a free tier, and the app stops starting new calls before the month's video allowance runs out. Video egress is the only limit that binds, at about 20 GB per full 12-person room-hour.

### Deployment layout

- **Frontend:** static assets served by the same Worker. Static asset requests are free and unlimited on Workers ([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)).
- **Signaling and API:** one Worker for OAuth, room creation, join tokens and TURN credentials, routing to one Durable Object per room. The room object holds membership, tracks and host actions, and runs signaling over WebSockets using the hibernation API.
- **Storage:** SQLite-backed Durable Objects for rooms, users and telemetry (5 GB free).
- **Media:** Cloudflare Realtime SFU and TURN.
- **Auth:** GitHub or Google OAuth. Email magic links would need an email-sending service, so they are dropped.
- **Hostname:** the free `*.workers.dev` subdomain with TLS. A custom domain is optional and would be the only paid item.
- **Environments:** local (`wrangler dev`), staging and production, each with its own Worker and Realtime app.

### Free-tier limits that bind

| Resource                   | Free limit                                                      | Beta use                                     | Headroom                                 |
| -------------------------- | --------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------- |
| Realtime SFU + TURN egress | 1,000 GB per month                                              | About 20 GB per full room-hour               | About 50 full room-hours a month         |
| Workers requests           | 100,000 per day; 10 ms CPU per invocation                       | Tokens, room creation, static pages are free | Ample; keep handlers light               |
| Durable Objects            | 100,000 requests and 13,000 GB-s per day; over-limit calls fail | Signaling and stats messages                 | Ample with hibernation and batched stats |
| Durable Object SQLite      | 5 GB                                                            | Rooms, users, 90 days of telemetry           | Ample                                    |

Limits are from Cloudflare's [Realtime](https://developers.cloudflare.com/realtime/sfu/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) pages. Client stats (C-6) are batched every 30 s over the signaling WebSocket, about 1,440 messages per full room-hour, to stay well inside the request limits.

### Stretching the 1,000 GB

Egress grows with participants times the streams each one receives, so room size and tile quality decide how far the allowance goes. A 6-person call uses roughly a quarter of the egress of a 12-person call.

| Profile     | What viewers receive                                                  | Down per participant | Egress per full room-hour | Full room-hours per month |
| ----------- | --------------------------------------------------------------------- | -------------------- | ------------------------- | ------------------------- |
| Standard    | Grid tiles at mid or low layer; speaker tile at 720p                  | About 3.7 Mbps       | About 20 GB               | About 50                  |
| Economy     | Every tile at 180p, 15 fps                                            | About 2.0 Mbps       | About 11 GB               | About 90                  |
| Audio-first | Video only for the active speaker (360p) and 3 recent speakers (180p) | About 1.3 Mbps       | About 7 GB                | About 145                 |

### Budget guard

- The room Durable Object adds each participant's measured receive bitrate (from client stats) to a monthly egress counter.
- At 80% of a 900 GB budget, hosts see a warning and new calls start on the Economy profile.
- At 900 GB, new calls are refused with a clear message until the month resets; calls in progress continue. The 100 GB margin covers estimation error.
- Compare the counter with Cloudflare's dashboard weekly; Cloudflare's figure is the one that counts.
- Load tests spend the same allowance: a 12-person hour costs about 20 GB, so test runs are capped at 10 to 15 minutes.

## Milestones

The beta runs in four phases, and each ends at a gate that must pass before the next starts. Durations are left off until team size and start date are known (see Open questions).

&#91;embedded content: beta roadmap · 4 phases, 4 gates\]

Gate 3 is the one that protects testers: nobody outside the team joins until the load, impairment and restrictive-network tests pass.

## Open questions

- [ ] How many full room-hours a month will the beta use? Under about 50 (90 on the Economy profile) fits Cloudflare's free allowance; more means the Oracle fallback or a small bill.
- [ ] On a free Cloudflare account, is Realtime usage past 1,000 GB blocked or billed? Check in the dashboard before launch; the pricing page does not say.
- [ ] Team size and target start date, so the roadmap can carry dates. The base-level build adds signaling, layer selection and reconnect work to phases 1 and 2.
- [ ] Is guest join without an account acceptable for the beta audience, or must every participant sign in?
- [ ] Does any beta use case (health, legal, HR) need E2EE on by default from day one?
- [ ] Is recording or transcription expected soon after the beta? If so, E2EE stays opt-in and recording needs its own component.
- [ ] Any compliance regime to design for now (GDPR data residency, HIPAA)?
- [ ] Are native iOS or Android apps planned, or is the browser the only client long term?

## Sources

- [What is WebRTC P2P mesh and why it can't scale?](https://bloggeek.me/webrtc-p2p-mesh/) (BlogGeek.me)
- [Cloudflare Realtime SFU pricing](https://developers.cloudflare.com/realtime/sfu/pricing/)
- [Cloudflare Realtime simulcast](https://developers.cloudflare.com/realtime/sfu/simulcast/)
- [Cloudflare Realtime TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)
- [Cloudflare Realtime video-room example](https://developers.cloudflare.com/realtime/sfu/examples/video-room/)
- [Orange Meets source](https://github.com/cloudflare/orange) and [Orange Me2eets E2EE write-up](https://blog.cloudflare.com/orange-me2eets-we-made-an-end-to-end-encrypted-video-calling-app-and-it-was/)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Oracle Always Free resources](https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm)
- [Oracle quietly halves Free Tier Ampere A1 limits](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/) (InfoQ)
- [LiveKit Cloud quotas and limits](https://docs.livekit.io/deploy/admin/quotas-and-limits/)
- [LiveKit deployment guide (TURN)](https://docs.livekit.io/transport/self-hosting/deployment/), for the Oracle fallback
- [mediasoup changelog](https://cdn.jsdelivr.net/npm/mediasoup@3.27.1/CHANGELOG.md)
- [RTCRtpScriptTransform on MDN](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpScriptTransform)
- [TURN relay usage from callstats.io data](https://webrtchacks.com/?p=2560) (webrtcHacks)
