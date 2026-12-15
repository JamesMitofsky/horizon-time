// One Durable Object per room. It owns who is in the call, what each of
// them publishes and pulls, the host's controls, and every SFU call made
// for a participant, and it runs all signaling over WebSockets with the
// hibernation API. Nothing else runs between two awaits, so the 12-person
// cap, checked and taken in one step, can't be raced past by two people
// joining at once. Waiting on the SFU or the Ledger does let other events
// in, so whatever was checked before such a wait is checked again after it.
//
// State lives in storage (`record` and `call`), not in fields, because a
// hibernated object is rebuilt from scratch on its next event; the fields
// below are caches of it.

import { DurableObject } from "cloudflare:workers";
import { profileForNewCall } from "../shared/budget.ts";
import { newParticipantId, newResumeSecret, randomId } from "../shared/ids.ts";
import {
  CLOSE,
  TRACK_KINDS,
  cleanName,
  cleanPlace,
  parseClientMessage,
  rejectedRequestId,
  type ClientMessage,
  type HostAction,
  type Place,
  type Role,
  type ServerMessage,
  type SfuRequest,
  type SfuResult,
  type StatsSample,
  type TrackName,
  MAX_PARTICIPANTS,
} from "../shared/protocol.ts";
import {
  activeEncodings,
  addChat,
  admission,
  dropSession,
  expiredReconnects,
  findPublication,
  leave,
  linkExpired,
  markLive,
  newCall,
  nextDeadline,
  publicationViews,
  removePublications,
  roster,
  shouldClose,
  view,
  type Call,
  type Participant,
  type Publication,
  type RoomRecord,
} from "../shared/room.ts";
import { ledger, type Env } from "./env.ts";
import { PLACE_HEADER } from "./location.ts";
import type { TelemetryRow } from "./ledger.ts";
import { CloudflareSfu, SfuError, type MediaTransport } from "./sfu.ts";
import { verify } from "./tokens.ts";

export interface JoinClaims {
  room: string;
  /** Participant ID: fresh for every token. */
  pid: string;
  /** Identity: `user:<provider>:<id>` or `guest:<id>`. */
  idn: string;
  name: string;
  role: Role;
}

export interface RoomInfo {
  exists: boolean;
  /** A call is in progress (someone is in it, or it hasn't closed yet). */
  active: boolean;
  locked: boolean;
  full: boolean;
  hostIdentity: string | null;
}

interface Attachment {
  pid: string;
}

/** Telemetry rows a room holds before sending them to the Ledger: about a
 * minute of a full room's 30 s batches. */
const OUTBOX_ROWS = 24;
const OUTBOX_MAX_AGE_MS = 5 * 60_000;
/** The most rows kept for a retry while the Ledger can't be reached. */
const OUTBOX_MAX_ROWS = 240;
/** The most one 30 s sample can add to the egress counter: 50 MB, about
 * 13 Mbps, well above the 3.7 Mbps a full grid pulls. Clients report their
 * own egress, so this bounds how far one can inflate the month's counter. */
const MAX_SAMPLE_BYTES = 50e6;

export class Room extends DurableObject<Env> {
  #record: RoomRecord | null | undefined;
  #call: Call | null | undefined;
  #sfu: MediaTransport;
  /** Per-participant chains, so one participant's SFU calls never overlap
   * even if a confused client sends a second before the first returns. */
  #queues = new Map<string, Promise<unknown>>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#sfu = new CloudflareSfu(
      env.SFU_API_BASE,
      env.REALTIME_APP_ID,
      env.REALTIME_APP_SECRET,
    );
    // Answer keepalive pings without waking the object.
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(
        JSON.stringify({ type: "ping" }),
        JSON.stringify({ type: "pong" }),
      ),
    );
  }

  // ---- State ---------------------------------------------------------

  async #load(): Promise<{ record: RoomRecord | null; call: Call | null }> {
    if (this.#record === undefined)
      this.#record = (await this.ctx.storage.get<RoomRecord>("record")) ?? null;
    if (this.#call === undefined)
      this.#call = (await this.ctx.storage.get<Call>("call")) ?? null;
    return { record: this.#record, call: this.#call };
  }

  async #save(): Promise<void> {
    const record = this.#record ?? null;
    const call = this.#call ?? null;
    if (record) await this.ctx.storage.put("record", record);
    if (call) await this.ctx.storage.put("call", call);
    else await this.ctx.storage.delete("call");
    if (record) {
      const at = nextDeadline(record, call);
      if (Number.isFinite(at)) await this.ctx.storage.setAlarm(at);
      else await this.ctx.storage.deleteAlarm();
    }
  }

  // ---- RPC from the Worker ---------------------------------------------

  /** Make this the room for `slug`. False if it already exists. */
  async create(slug: string, hostIdentity: string): Promise<boolean> {
    const { record } = await this.#load();
    if (record) return false;
    const now = Date.now();
    this.#record = { slug, hostIdentity, createdAt: now, idleSince: now };
    await this.#save();
    return true;
  }

  async info(): Promise<RoomInfo> {
    const { record, call } = await this.#load();
    if (!record || (linkExpired(record, Date.now()) && !call))
      return {
        exists: false,
        active: false,
        locked: false,
        full: false,
        hostIdentity: null,
      };
    return {
      exists: true,
      active: call !== null,
      locked: call?.locked ?? false,
      full: call
        ? Object.keys(call.participants).length >= MAX_PARTICIPANTS
        : false,
      hostIdentity: record.hostIdentity,
    };
  }

  // ---- WebSocket lifecycle -------------------------------------------

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Expected a WebSocket", { status: 426 });
    const url = new URL(request.url);
    const { 0: client, 1: server } = new WebSocketPair();

    const refuse = (code: number, reason: string): Response => {
      // A browser can't read an HTTP status from a failed upgrade, so the
      // reason travels as a close code on an accepted socket.
      server.accept();
      server.close(code, reason);
      return new Response(null, { status: 101, webSocket: client });
    };

    const claims = await verify<JoinClaims>(
      this.env.AUTH_SECRET,
      "join",
      url.searchParams.get("token"),
    );
    const { record } = await this.#load();
    if (!claims || !record || claims.room !== record.slug)
      return refuse(CLOSE.unauthorized, "token");
    const now = Date.now();
    if (linkExpired(record, now) && !this.#call)
      return refuse(CLOSE.closed, "expired");

    const participant = await this.#admit(
      claims,
      url.searchParams.get("resume"),
      now,
      placeFrom(request),
    );
    if (typeof participant === "string") {
      const code = participant === "token" ? CLOSE.unauthorized : CLOSE.refused;
      return refuse(code, participant);
    }

    // A newer connection replaces an older one for the same participant
    // (a reload, or a reconnect that beat the old socket's close).
    for (const old of this.ctx.getWebSockets(participant.id)) {
      try {
        old.close(CLOSE.replaced, "replaced");
      } catch {
        // Already closing.
      }
    }
    this.ctx.acceptWebSocket(server, [participant.id]);
    server.serializeAttachment({ pid: participant.id } satisfies Attachment);

    const call = this.#call!;
    await this.#save();
    this.#send(server, {
      type: "welcome",
      self: view(participant),
      resume: `${participant.id}.${participant.resume}`,
      participants: roster(call),
      publications: publicationViews(call),
      locked: call.locked,
      profile: call.profile,
      budgetWarning: call.profile !== "standard",
      chat: call.chat,
    });
    this.#broadcastRoster();
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Seat a participant, or say why not: a refusal the user sees, or
   * `token` for a token that can't be used. */
  async #admit(
    claims: JoinClaims,
    resume: string | null,
    now: number,
    place: Place | null,
  ): Promise<Participant | string> {
    let call = this.#call ?? null;
    if (call?.usedTokens.includes(claims.pid)) return "token";

    // A reconnect within the grace period keeps its participant.
    if (call && resume) {
      const [pid, secret] = resume.split(".");
      const p = pid ? call.participants[pid] : undefined;
      if (p && p.resume === secret && p.identity === claims.idn) {
        p.disconnectedAt = null;
        // A reconnect can come from another network, and with it another
        // place.
        p.place = place;
        call.emptySince = null;
        call.usedTokens.push(claims.pid);
        return p;
      }
    }

    if (!call) {
      // A new call: refused once the month's budget is spent, and started
      // on Economy past the warning line. Calls in progress carry on.
      const budget = await ledger(this.env).budget();
      // Someone else may have started the call while this one was asking.
      call = this.#call ?? null;
      if (call?.usedTokens.includes(claims.pid)) return "token";
      if (!call) {
        if (budget.state === "blocked") return "budget";
        call = newCall(now, profileForNewCall(budget.state));
        this.#call = call;
      }
    }
    const refusal = admission(call, claims.idn, claims.role);
    if (refusal) {
      if (Object.keys(call.participants).length === 0) this.#call = null;
      return refusal;
    }
    const name = cleanName(claims.name) ?? "Guest";
    const p: Participant = {
      id: claims.pid,
      identity: claims.idn,
      name,
      role: claims.role,
      place,
      resume: newResumeSecret(),
      sessionId: null,
      micOn: false,
      cameraOn: false,
      quality: null,
      joinedAt: now,
      disconnectedAt: null,
    };
    call.participants[p.id] = p;
    call.usedTokens.push(claims.pid);
    call.emptySince = null;
    return p;
  }

  override async webSocketMessage(
    ws: WebSocket,
    raw: string | ArrayBuffer,
  ): Promise<void> {
    if (typeof raw !== "string") return;
    const pid = this.#pid(ws);
    const { call } = await this.#load();
    const me = pid && call?.participants[pid];
    if (!call || !me) {
      ws.close(CLOSE.closed, "closed");
      return;
    }
    const msg = parseClientMessage(raw);
    if (!msg) {
      this.#send(ws, { type: "error", error: "bad message" });
      // The browser is waiting on a request, and runs nothing else on its
      // connection until it hears back.
      const id = rejectedRequestId(raw);
      if (id !== null)
        this.#send(ws, {
          type: "response",
          id,
          ok: false,
          error: "bad message",
        });
      return;
    }
    await this.#handle(ws, call, me, msg);
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
    await this.#disconnected(ws, code === 1000 && reason === "leave");
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.#disconnected(ws, false);
  }

  async #disconnected(ws: WebSocket, left: boolean): Promise<void> {
    const pid = this.#pid(ws);
    const { call } = await this.#load();
    const p = pid && call?.participants[pid];
    if (!call || !p) return;
    // Replaced by a newer socket: nothing changed.
    const others = this.ctx
      .getWebSockets(p.id)
      .filter((s) => s !== ws && s.readyState === WebSocket.OPEN);
    if (others.length) return;
    if (left) {
      await this.#remove(call, p.id);
      await this.#save();
      return;
    }
    p.disconnectedAt = Date.now();
    await this.#save();
    this.#broadcastRoster();
  }

  override async alarm(): Promise<void> {
    const { record, call } = await this.#load();
    if (!record) return;
    const now = Date.now();
    if (call) {
      for (const pid of expiredReconnects(call, now))
        await this.#remove(call, pid);
      if (shouldClose(call, now)) await this.#closeCall(now);
    } else if (linkExpired(record, now)) {
      await this.ctx.storage.deleteAll();
      this.#record = null;
      this.#call = null;
      return;
    }
    await this.#save();
  }

  // ---- Messages ------------------------------------------------------

  async #handle(
    ws: WebSocket,
    call: Call,
    me: Participant,
    msg: ClientMessage,
  ): Promise<void> {
    switch (msg.type) {
      case "request": {
        const prior = this.#queues.get(me.id) ?? Promise.resolve();
        const run = prior.then(() => this.#sfuRequest(call, me, msg.request));
        this.#queues.set(
          me.id,
          run.catch(() => undefined),
        );
        try {
          const result = await run;
          this.#send(ws, { type: "response", id: msg.id, ok: true, result });
        } catch (err) {
          this.#send(ws, {
            type: "response",
            id: msg.id,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
            ...(err instanceof SfuError
              ? { sfu: { status: err.status, code: err.code } }
              : {}),
          });
        }
        await this.#save();
        return;
      }
      case "state": {
        if (msg.micOn !== undefined) me.micOn = msg.micOn;
        if (msg.cameraOn !== undefined) me.cameraOn = msg.cameraOn;
        await this.#save();
        this.#broadcastRoster();
        return;
      }
      case "live": {
        if (markLive(call, me.id, msg.mids)) {
          await this.#save();
          this.#broadcast({
            type: "publications",
            publications: publicationViews(call),
          });
        }
        return;
      }
      case "chat": {
        const message = {
          from: me.id,
          name: me.name,
          text: msg.text,
          at: Date.now(),
        };
        addChat(call, message);
        await this.#save();
        this.#broadcast({ type: "chat", message });
        return;
      }
      case "stats": {
        await this.#stats(call, me, msg.samples, msg.quality);
        return;
      }
      case "host": {
        if (me.role !== "host") {
          this.#send(ws, { type: "error", error: "host only" });
          return;
        }
        await this.#hostAction(call, me, msg.command);
        return;
      }
      case "ping":
        this.#send(ws, { type: "pong" });
        return;
    }
  }

  async #sessionFor(me: Participant): Promise<string> {
    if (!me.sessionId) me.sessionId = await this.#sfu.newSession();
    return me.sessionId;
  }

  /** Whether a participant is still in this call: they can leave, be
   * removed, or have the call end while the SFU is answering for them. */
  #seated(call: Call, me: Participant): boolean {
    return this.#call === call && call.participants[me.id] === me;
  }

  /** Stop media at the SFU without the browser. The session may already be
   * gone, or the SFU unreachable; it reclaims a dead session either way. */
  async #forceClose(sessionId: string, mids: string[]): Promise<void> {
    if (!mids.length) return;
    try {
      await this.#sfu.close(sessionId, mids, null);
    } catch (err) {
      console.warn("force close", err);
    }
  }

  async #sfuRequest(
    call: Call,
    me: Participant,
    req: SfuRequest,
  ): Promise<SfuResult> {
    switch (req.op) {
      case "publish": {
        const names = req.tracks.map((t) => t.trackName);
        if (new Set(names).size !== names.length)
          throw new Error("a track name twice");
        for (const t of req.tracks) {
          if (findPublication(call, me.id, t.trackName))
            throw new Error(`${t.trackName} is already published`);
        }
        const sessionId = await this.#sessionFor(me);
        const tracks = req.tracks.map((t) => ({
          ...t,
          sfuTrackName: `${t.trackName}-${randomId(6)}`,
        }));
        const res = await this.#sfu.publish(
          sessionId,
          req.offer,
          tracks.map((t) => ({ mid: t.mid, trackName: t.sfuTrackName })),
        );
        if (!this.#seated(call, me)) {
          await this.#forceClose(
            sessionId,
            tracks.map((t) => t.mid),
          );
          throw new Error("no longer in the call");
        }
        const failed = [];
        // One screen at a time, the latest share winning: a new one takes
        // over from whoever is sharing. Checked now, after the SFU's
        // answer, since a share may have started during the wait.
        const taken: Publication[] = [];
        for (const t of tracks) {
          const r = res.tracks.find((x) => x.trackName === t.sfuTrackName);
          if (!r || r.error) {
            failed.push({ mid: t.mid, error: r?.error ?? "no result" });
            continue;
          }
          if (t.trackName === "screen")
            for (const pub of call.publications.filter(
              (p) => p.trackName === "screen" && p.participantId !== me.id,
            ))
              taken.push(
                ...removePublications(call, pub.participantId, [pub.mid]),
              );
          call.publications.push({
            participantId: me.id,
            trackName: t.trackName,
            kind: TRACK_KINDS[t.trackName],
            simulcast: t.simulcast,
            sessionId,
            mid: t.mid,
            sfuTrackName: t.sfuTrackName,
            live: false,
          });
          if (t.simulcast) this.#sendEncodings(call, me.id, t.trackName);
        }
        for (const pub of taken)
          for (const ws of this.ctx.getWebSockets(pub.participantId))
            this.#send(ws, { type: "screen-taken", by: me.id });
        this.#broadcast({
          type: "publications",
          publications: publicationViews(call),
        });
        // Its sharer's browser stops sending when told, but the SFU stops
        // forwarding now, whatever that browser does.
        for (const pub of taken)
          await this.#forceClose(pub.sessionId, [pub.mid]);
        return { op: "publish", answer: res.answer, failed };
      }

      case "unpublish": {
        const own = new Set(
          call.publications
            .filter((p) => p.participantId === me.id)
            .map((p) => p.mid),
        );
        if (!me.sessionId || !req.mids.every((m) => own.has(m)))
          throw new Error("not your publication");
        const res = await this.#sfu.close(me.sessionId, req.mids, req.offer);
        removePublications(call, me.id, req.mids);
        this.#broadcast({
          type: "publications",
          publications: publicationViews(call),
        });
        return {
          op: "unpublish",
          answer: res.answer,
          failed: res.tracks
            .filter((t) => t.error)
            .map((t) => ({ mid: t.mid ?? "", error: t.error! })),
        };
      }

      case "subscribe": {
        const wanted: Array<{
          req: (typeof req.tracks)[number];
          pub: Publication;
        }> = [];
        const tracks: Extract<SfuResult, { op: "subscribe" }>["tracks"] = [];
        for (const t of req.tracks) {
          const pub =
            t.participantId === me.id
              ? undefined
              : findPublication(call, t.participantId, t.trackName);
          if (!pub) tracks.push({ ...t, mid: null, error: "not published" });
          else wanted.push({ req: t, pub });
        }
        let offer: string | null = null;
        if (wanted.length) {
          const sessionId = await this.#sessionFor(me);
          const res = await this.#sfu.subscribe(
            sessionId,
            wanted.map(({ req: t, pub }) => ({
              sessionId: pub.sessionId,
              trackName: pub.sfuTrackName,
              ...(pub.simulcast ? { preferredRid: t.rid ?? "h" } : {}),
            })),
          );
          if (!this.#seated(call, me)) {
            await this.#forceClose(
              sessionId,
              res.tracks.flatMap((t) => (t.mid ? [t.mid] : [])),
            );
            throw new Error("no longer in the call");
          }
          offer = res.offer;
          const subs = (call.subscriptions[me.id] ??= []);
          const publishers = new Set<string>();
          for (const { req: t, pub } of wanted) {
            const r = res.tracks.find(
              (x) =>
                x.sessionId === pub.sessionId &&
                x.trackName === pub.sfuTrackName,
            );
            if (!r || r.error || !r.mid) {
              tracks.push({ ...t, mid: null, error: r?.error ?? "no result" });
              continue;
            }
            subs.push({
              mid: r.mid,
              participantId: pub.participantId,
              trackName: pub.trackName,
              rid: pub.simulcast ? (t.rid ?? "h") : null,
            });
            tracks.push({ ...t, mid: r.mid });
            if (pub.simulcast) publishers.add(pub.participantId);
          }
          for (const pid of publishers)
            this.#sendEncodings(call, pid, "camera");
        }
        return { op: "subscribe", offer, tracks };
      }

      case "unsubscribe": {
        if (!me.sessionId) throw new Error("no session");
        // Closing one's own receiving transceivers is always allowed, even
        // ones whose publisher has gone; publications go through unpublish.
        const ownPublished = new Set(
          call.publications
            .filter((p) => p.participantId === me.id)
            .map((p) => p.mid),
        );
        if (req.mids.some((m) => ownPublished.has(m)))
          throw new Error("use unpublish for your own tracks");
        const res = await this.#sfu.close(me.sessionId, req.mids, req.offer);
        const subs = call.subscriptions[me.id] ?? [];
        const dropped = subs.filter((s) => req.mids.includes(s.mid));
        call.subscriptions[me.id] = subs.filter((s) => !dropped.includes(s));
        for (const pid of new Set(dropped.map((s) => s.participantId)))
          this.#sendEncodings(call, pid, "camera");
        return {
          op: "unsubscribe",
          answer: res.answer,
          failed: res.tracks
            .filter((t) => t.error)
            .map((t) => ({ mid: t.mid ?? "", error: t.error! })),
        };
      }

      case "renegotiate": {
        if (!me.sessionId) throw new Error("no session");
        await this.#sfu.renegotiate(me.sessionId, req.answer);
        return { op: "renegotiate" };
      }

      case "layer": {
        const sub = call.subscriptions[me.id]?.find((s) => s.mid === req.mid);
        if (!me.sessionId || !sub || sub.rid === null)
          throw new Error("not a simulcast subscription");
        const [r] = await this.#sfu.setLayers(me.sessionId, [
          { mid: req.mid, rid: req.rid },
        ]);
        if (r?.error)
          return { op: "layer", failed: [{ mid: req.mid, error: r.error }] };
        sub.rid = req.rid;
        this.#sendEncodings(call, sub.participantId, sub.trackName);
        return { op: "layer", failed: [] };
      }

      case "reset": {
        // The browser closed its RTCPeerConnection: the SFU reclaims the old
        // session on its own, and the browser will republish and resubscribe.
        const held = call.subscriptions[me.id] ?? [];
        const hadPublications = call.publications.some(
          (p) => p.participantId === me.id,
        );
        dropSession(call, me.id);
        for (const pid of new Set(held.map((s) => s.participantId)))
          this.#sendEncodings(call, pid, "camera");
        if (hadPublications)
          this.#broadcast({
            type: "publications",
            publications: publicationViews(call),
          });
        return { op: "reset" };
      }
    }
  }

  /** Tell a publisher which of a simulcast track's encodings to keep on. */
  #sendEncodings(call: Call, publisherId: string, trackName: TrackName): void {
    const pub = findPublication(call, publisherId, trackName);
    if (!pub?.simulcast) return;
    const active = activeEncodings(call, publisherId, trackName);
    for (const ws of this.ctx.getWebSockets(publisherId))
      this.#send(ws, { type: "encodings", trackName, active });
  }

  async #hostAction(
    call: Call,
    host: Participant,
    cmd: HostAction,
  ): Promise<void> {
    switch (cmd.action) {
      case "lock":
        call.locked = cmd.locked;
        await this.#save();
        this.#broadcastRoster();
        return;
      case "mute": {
        const target = call.participants[cmd.participantId];
        if (!target) return;
        target.micOn = false;
        for (const ws of this.ctx.getWebSockets(target.id))
          this.#send(ws, { type: "muted-by-host" });
        await this.#save();
        this.#broadcastRoster();
        return;
      }
      case "remove": {
        const target = call.participants[cmd.participantId];
        if (!target || target.id === host.id) return;
        if (!call.removed.includes(target.identity))
          call.removed.push(target.identity);
        await this.#remove(call, target.id);
        for (const ws of this.ctx.getWebSockets(target.id)) {
          this.#send(ws, { type: "end", reason: "removed" });
          ws.close(CLOSE.removed, "removed");
        }
        await this.#save();
        return;
      }
      case "end":
        for (const ws of this.ctx.getWebSockets()) {
          this.#send(ws, { type: "end", reason: "ended" });
          ws.close(CLOSE.ended, "ended");
        }
        await this.#closeCall(Date.now());
        await this.#save();
        return;
    }
  }

  /**
   * Take a participant out of the call and stop their media at the SFU:
   * their publications (so nobody keeps receiving them) and their
   * subscriptions (so a removed participant whose browser ignores the
   * close stops receiving everyone else). Forced closes need no SDP.
   *
   * Everyone else hears first, then the SFU: the roster (their tile goes)
   * and the publications (the transceivers close) go out before the
   * forced close, a round trip to Cloudflare's API that the people still
   * in the call would otherwise watch a frozen tile through. The room's
   * state has already changed, so nothing the wait lets in sees them.
   */
  async #remove(call: Call, pid: string): Promise<void> {
    const p = call.participants[pid];
    if (!p) return;
    const sessionId = p.sessionId;
    const subMids = (call.subscriptions[pid] ?? []).map((s) => s.mid);
    const held = call.subscriptions[pid] ?? [];
    const gone = leave(call, pid, Date.now());
    // Not to a call that has ended: a new one may have started since, and
    // `#broadcastRoster` only speaks for the current one.
    if (this.#call === call) {
      this.#broadcastRoster();
      if (gone.length)
        this.#broadcast({
          type: "publications",
          publications: publicationViews(call),
        });
    }
    for (const publisher of new Set(held.map((s) => s.participantId)))
      this.#sendEncodings(call, publisher, "camera");
    if (sessionId)
      await this.#forceClose(sessionId, [
        ...gone.map((g) => g.mid),
        ...subMids,
      ]);
  }

  async #closeCall(now: number): Promise<void> {
    const call = this.#call;
    if (!call) return;
    // Ended before the waits below, so that someone arriving during them
    // starts a new call instead of taking a seat in this one.
    this.#call = null;
    if (this.#record) this.#record.idleSince = now;
    for (const pid of Object.keys(call.participants))
      await this.#remove(call, pid);
    await this.#flushTelemetry(true);
  }

  // ---- Telemetry -----------------------------------------------------

  async #stats(
    call: Call,
    me: Participant,
    samples: StatsSample[],
    quality: Participant["quality"],
  ): Promise<void> {
    if (quality !== me.quality) {
      me.quality = quality;
      this.#broadcastRoster();
    }
    const outbox = (await this.ctx.storage.get<TelemetryRow[]>("outbox")) ?? [];
    let egress = (await this.ctx.storage.get<number>("egress")) ?? 0;
    for (const s of samples) {
      outbox.push({ ...s, room: this.#record!.slug, participantId: me.id });
      egress += Math.min(s.bytesReceived, MAX_SAMPLE_BYTES);
    }
    await this.ctx.storage.put({ outbox, egress, call });
    await this.#flushTelemetry(false);
  }

  /** Send batched telemetry and measured egress to the Ledger. If the
   * month's budget runs out mid-call the call carries on; only new calls
   * are refused, by `#admit`. */
  async #flushTelemetry(force: boolean): Promise<void> {
    const outbox = (await this.ctx.storage.get<TelemetryRow[]>("outbox")) ?? [];
    const egress = (await this.ctx.storage.get<number>("egress")) ?? 0;
    if (!outbox.length && !egress) return;
    const oldest = outbox[0]?.at ?? Date.now();
    if (
      !force &&
      outbox.length < OUTBOX_ROWS &&
      Date.now() - oldest < OUTBOX_MAX_AGE_MS
    )
      return;
    // Taken out before sending: samples that arrive while the Ledger is
    // answering start a new batch, rather than being deleted with this one
    // or sent twice.
    await this.ctx.storage.delete(["outbox", "egress"]);
    try {
      await ledger(this.env).record(outbox, egress);
    } catch (err) {
      console.warn("telemetry", err);
      const since =
        (await this.ctx.storage.get<TelemetryRow[]>("outbox")) ?? [];
      const more = (await this.ctx.storage.get<number>("egress")) ?? 0;
      await this.ctx.storage.put({
        outbox: [...outbox, ...since].slice(-OUTBOX_MAX_ROWS),
        egress: egress + more,
      });
    }
  }

  // ---- Sending ---------------------------------------------------------

  #pid(ws: WebSocket): string | null {
    const a = ws.deserializeAttachment() as Attachment | null;
    return a?.pid ?? null;
  }

  #send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Closing; its close handler will clean up.
    }
  }

  #broadcast(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(text);
      } catch {
        // As above.
      }
    }
  }

  #broadcastRoster(): void {
    const call = this.#call;
    if (!call) return;
    this.#broadcast({
      type: "roster",
      participants: roster(call),
      locked: call.locked,
    });
  }
}

/** The caller's place, as the Worker put it on the request
 * (`withPlace`), held to the same shape as anything else the room parses
 * before it's stored and shown to everyone. */
function placeFrom(request: Request): Place | null {
  const raw = request.headers.get(PLACE_HEADER);
  if (!raw) return null;
  try {
    return cleanPlace(JSON.parse(raw));
  } catch {
    return null;
  }
}
