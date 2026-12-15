// The browser's end of the signaling WebSocket: requests with responses,
// messages pushed by the room, and reconnecting. A dropped socket is
// reopened with backoff and the participant's resume secret, so it keeps
// its seat (F-9); a fresh join token is fetched for every attempt, as the
// first one is spent.

import {
  CLOSE,
  type ClientMessage,
  type ServerMessage,
  type SfuRequest,
  type SfuResult,
} from "../shared/protocol.ts";
import { fetchToken, type JoinGrant } from "./api.ts";

export type SignalState =
  | { kind: "connecting" }
  | { kind: "open" }
  | { kind: "reconnecting"; attempt: number }
  /** Final: removed, ended, refused, closed, or left. */
  | { kind: "ended"; reason: string };

const FINAL: Record<number, string> = {
  [CLOSE.removed]: "removed",
  [CLOSE.ended]: "ended",
  [CLOSE.refused]: "refused",
  [CLOSE.closed]: "closed",
};

/** The socket dropped with a request unanswered: the room may or may not
 * have carried it out. */
export class ConnectionLost extends Error {
  constructor() {
    super("connection lost");
  }
}

/** The signal has ended for good (left, removed, ended, refused, lost): a
 * request made or waiting now will never be sent. */
export class SignalEnded extends ConnectionLost {
  readonly reason: string;
  constructor(reason: string) {
    super();
    this.reason = reason;
    this.message = `signal ended: ${reason}`;
  }
}

/** The room answered a request with a refusal. `sfu` is set when the
 * refusal was the SFU's. */
export class RequestFailed extends Error {
  readonly sfu: { status: number; code: string | null } | null;
  constructor(
    message: string,
    sfu: { status: number; code: string | null } | null,
  ) {
    super(message);
    this.sfu = sfu;
  }
}

/** A result is the answer to the request it's paired with by ID. */
const answers = <R extends SfuResult["op"]>(
  result: SfuResult,
  op: R,
): result is Extract<SfuResult, { op: R }> => result.op === op;

/** The next time the socket opens, as something to wait on, or to be told
 * it never will. */
class Opening {
  readonly promise: Promise<void>;
  resolve!: () => void;
  reject!: (err: Error) => void;
  constructor() {
    this.promise = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    // Nobody may be waiting when it's refused.
    this.promise.catch(() => {});
  }
}

const PING_MS = 20_000;
/** Give up after this long without a connection: past the room's 30 s
 * grace period the seat is gone anyway, but a new seat may be free. */
const GIVE_UP_MS = 120_000;

export class Signal {
  readonly slug: string;
  #name: string | null;
  #ws: WebSocket | null = null;
  #resume: string | null = null;
  #nextId = 1;
  #pending = new Map<
    number,
    { resolve: (r: SfuResult) => void; reject: (e: Error) => void }
  >();
  #open = new Opening();
  #ping: ReturnType<typeof setInterval> | null = null;
  #lostAt: number | null = null;
  #attempt = 0;
  #stopped = false;

  state: SignalState = { kind: "connecting" };
  grant: JoinGrant | null = null;
  onMessage: (msg: ServerMessage) => void = () => {};
  onState: (state: SignalState) => void = () => {};

  constructor(slug: string, name: string | null) {
    this.slug = slug;
    this.#name = name;
  }

  /** Connect with a grant from the pre-join screen. */
  connect(grant: JoinGrant): void {
    this.grant = grant;
    this.#dial(grant.token);
  }

  #setState(state: SignalState): void {
    this.state = state;
    this.onState(state);
  }

  #dial(token: string): void {
    const q = new URLSearchParams({ token });
    if (this.#resume) q.set("resume", this.#resume);
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(
      `${proto}//${location.host}/api/rooms/${this.slug}/ws?${q}`,
    );
    this.#ws = ws;
    ws.onmessage = (e: MessageEvent<unknown>) => {
      if (ws !== this.#ws || typeof e.data !== "string") return;
      let msg: ServerMessage;
      try {
        // The room's own messages, from the Worker deployed with this page.
        msg = JSON.parse(e.data) as ServerMessage;
      } catch (err) {
        console.warn("Unreadable message from the room:", err);
        return;
      }
      if (msg.type === "welcome") {
        this.#resume = msg.resume;
        this.#attempt = 0;
        this.#lostAt = null;
        this.#setState({ kind: "open" });
        this.#open.resolve();
      }
      if (msg.type === "response") {
        const p = this.#pending.get(msg.id);
        this.#pending.delete(msg.id);
        if (msg.ok) p?.resolve(msg.result);
        else p?.reject(new RequestFailed(msg.error, msg.sfu ?? null));
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = (e) => this.#closed(ws, e.code, e.reason);
    this.#ping ??= setInterval(() => this.#send({ type: "ping" }), PING_MS);
  }

  #closed(ws: WebSocket, code: number, reason: string): void {
    if (ws !== this.#ws) return;
    this.#ws = null;
    this.#rejectPending(new ConnectionLost());
    this.#open = new Opening();
    const final = FINAL[code];
    if (this.#stopped || final) {
      this.#stop(final ? `${final}${reason ? `:${reason}` : ""}` : "left");
      return;
    }
    // Unauthorized (an expired or spent token, or a lost seat) and
    // replaced are worth one more try with a fresh token, like a drop.
    this.#retry();
  }

  #retry(): void {
    this.#lostAt ??= Date.now();
    if (Date.now() - this.#lostAt > GIVE_UP_MS) {
      this.#stop("lost");
      return;
    }
    this.#attempt++;
    this.#setState({ kind: "reconnecting", attempt: this.#attempt });
    const delay =
      Math.min(500 * 2 ** (this.#attempt - 1), 8000) *
      (0.5 + Math.random() / 2);
    setTimeout(() => void this.#redial(), delay);
  }

  async #redial(): Promise<void> {
    if (this.#stopped) return;
    try {
      const grant = await fetchToken(this.slug, this.#name, true);
      this.grant = { ...grant };
      this.#dial(grant.token);
    } catch (err) {
      // A refusal from the token route (the room ended, or is gone) is
      // final; a network error is one more failed attempt.
      if (err instanceof Error && /not-found|budget/.test(err.message))
        this.#stop(err.message);
      else this.#retry();
    }
  }

  #rejectPending(err: Error): void {
    for (const p of this.#pending.values()) p.reject(err);
    this.#pending.clear();
  }

  /** End for good, once: whatever is waiting on the socket hears that it
   * never will. */
  #stop(reason: string): void {
    if (this.state.kind === "ended") return;
    this.#stopped = true;
    if (this.#ping) clearInterval(this.#ping);
    const ended = new SignalEnded(reason);
    this.#rejectPending(ended);
    this.#open.reject(ended);
    this.#setState({ kind: "ended", reason });
  }

  #send(msg: ClientMessage): boolean {
    if (this.#ws?.readyState !== WebSocket.OPEN) return false;
    this.#ws.send(JSON.stringify(msg));
    return true;
  }

  /** Send a fire-and-forget message; dropped while disconnected, since
   * everything sent this way is restated after a reconnect. */
  send(msg: Exclude<ClientMessage, { type: "request" }>): void {
    this.#send(msg);
  }

  /** An SFU call through the room, once connected. */
  async request<R extends SfuResult["op"]>(
    request: SfuRequest & { op: R },
  ): Promise<Extract<SfuResult, { op: R }>> {
    // It can drop again between opening and this running. Once the signal
    // has ended, the wait is refused rather than kept forever.
    do await this.#open.promise;
    while (!this.#ws);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, {
        resolve: (result) =>
          answers(result, request.op)
            ? resolve(result)
            : reject(
                new RequestFailed(
                  `${request.op} answered as ${result.op}`,
                  null,
                ),
              ),
        reject,
      });
      // Not sent if the socket is already closing; its close, still to
      // come, rejects everything pending.
      this.#send({ type: "request", id, request });
    });
  }

  /** Leave for good. */
  leave(): void {
    const ws = this.#ws;
    // Forgotten first, so its close, still to come, isn't taken for a drop.
    this.#ws = null;
    ws?.close(1000, "leave");
    this.#stop("left");
  }
}
