// The one account-wide Durable Object: the month's egress counter (the
// budget guard, N-11), the quality telemetry rooms send it, and the abuse
// limits on room creation and join tokens. Rooms batch their telemetry
// before sending it here, so it sees a few requests a minute per full room.

import { DurableObject } from "cloudflare:workers";
import { budgetState, monthKey, type BudgetState } from "../shared/budget.ts";
import type { StatsSample } from "../shared/protocol.ts";
import type { Env } from "./env.ts";

/** Telemetry is kept this long (Security and privacy: Data handling). */
export const TELEMETRY_RETENTION_MS = 90 * 24 * 60 * 60_000;
const PRUNE_EVERY_MS = 60 * 60_000;

export interface TelemetryRow extends StatsSample {
  room: string;
  participantId: string;
}

export interface Budget {
  month: string;
  bytes: number;
  state: BudgetState;
}

export class Ledger extends DurableObject<Env> {
  #sql: SqlStorage;
  #prunedAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#sql = ctx.storage.sql;
    this.#sql.exec(`
      CREATE TABLE IF NOT EXISTS egress (
        month TEXT PRIMARY KEY,
        bytes INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS samples (
        room TEXT NOT NULL,
        participant TEXT NOT NULL,
        at INTEGER NOT NULL,
        rtt_ms REAL, jitter_ms REAL, packet_loss REAL,
        frames_decoded INTEGER, frames_dropped INTEGER, freezes INTEGER,
        concealment REAL, bytes_received INTEGER, bytes_sent INTEGER,
        candidate TEXT, transport TEXT
      );
      CREATE INDEX IF NOT EXISTS samples_at ON samples (at);
      CREATE TABLE IF NOT EXISTS limits (
        key TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        count INTEGER NOT NULL
      );
    `);
  }

  budget(now = Date.now()): Budget {
    const month = monthKey(now);
    const row = this.#sql
      .exec<{ bytes: number }>(
        "SELECT bytes FROM egress WHERE month = ?",
        month,
      )
      .toArray()[0];
    const bytes = row?.bytes ?? 0;
    return { month, bytes, state: budgetState(bytes) };
  }

  /** Add a room's measured egress and telemetry. Returns the budget after. */
  record(rows: TelemetryRow[], egressBytes: number): Budget {
    const now = Date.now();
    if (egressBytes > 0) {
      this.#sql.exec(
        `INSERT INTO egress (month, bytes) VALUES (?, ?)
         ON CONFLICT (month) DO UPDATE SET bytes = bytes + excluded.bytes`,
        monthKey(now),
        Math.round(egressBytes),
      );
    }
    for (const r of rows) {
      this.#sql.exec(
        `INSERT INTO samples VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        r.room,
        r.participantId,
        Math.round(r.at),
        r.rttMs,
        r.jitterMs,
        r.packetLoss,
        r.framesDecoded,
        r.framesDropped,
        r.freezeCount,
        r.concealment,
        r.bytesReceived,
        r.bytesSent,
        r.candidateType,
        r.transport,
      );
    }
    if (now - this.#prunedAt > PRUNE_EVERY_MS) {
      this.#sql.exec(
        "DELETE FROM samples WHERE at < ?",
        now - TELEMETRY_RETENTION_MS,
      );
      this.#sql.exec(
        "DELETE FROM limits WHERE window_start < ?",
        now - 24 * 60 * 60_000,
      );
      this.#prunedAt = now;
    }
    return this.budget(now);
  }

  /**
   * A fixed-window rate limit: true if this is at most the `limit`th use
   * of `key` in the current window. Durable Objects run one request at a
   * time, so the read and the write can't interleave with another caller's.
   */
  take(key: string, limit: number, windowMs: number): boolean {
    const now = Date.now();
    const windowStart = now - (now % windowMs);
    const row = this.#sql
      .exec<{ window_start: number; count: number }>(
        "SELECT window_start, count FROM limits WHERE key = ?",
        key,
      )
      .toArray()[0];
    const count = row && row.window_start === windowStart ? row.count : 0;
    if (count >= limit) return false;
    this.#sql.exec(
      `INSERT INTO limits (key, window_start, count) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET window_start = excluded.window_start, count = excluded.count`,
      key,
      windowStart,
      count + 1,
    );
    return true;
  }
}
