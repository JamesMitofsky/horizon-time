// Quality stats (C-6): read from `RTCPeerConnection.getStats()` every 30 s
// and sent to the room in one message, as deltas over the interval. The
// room adds `bytesReceived` to the month's egress counter, so it must be a
// delta, and must count everything received from the SFU.

import type { StatsSample } from "../shared/protocol.ts";
import { classifyQuality } from "../shared/quality.ts";

export const STATS_INTERVAL_MS = 30_000;

interface Totals {
  bytesReceived: number;
  bytesSent: number;
  packetsReceived: number;
  packetsLost: number;
  framesDecoded: number;
  framesDropped: number;
  freezeCount: number;
  concealedSamples: number;
  totalSamples: number;
}

const ZERO: Totals = {
  bytesReceived: 0,
  bytesSent: 0,
  packetsReceived: 0,
  packetsLost: 0,
  framesDecoded: 0,
  framesDropped: 0,
  freezeCount: 0,
  concealedSamples: 0,
  totalSamples: 0,
};

type Stat = Record<string, unknown> & { type: string; id: string };
const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

export class StatsCollector {
  #prev: Totals = ZERO;
  #pc: () => RTCPeerConnection;
  #last: RTCPeerConnection | null = null;

  /** `pc` returns the current connection, which reconnecting replaces. */
  constructor(pc: () => RTCPeerConnection) {
    this.#pc = pc;
  }

  async sample(): Promise<StatsSample> {
    const pc = this.#pc();
    // A replacement connection's counters start again from zero.
    if (pc !== this.#last) {
      this.#last = pc;
      this.#prev = ZERO;
    }
    const report = await pc.getStats();
    const stats = [...(report as unknown as Map<string, Stat>).values()];
    const totals: Totals = { ...ZERO };
    let jitterSum = 0;
    let jitterCount = 0;
    let rttMs: number | null = null;
    let candidateType: StatsSample["candidateType"] = null;
    let transport: StatsSample["transport"] = null;

    for (const s of stats) {
      if (s.type === "inbound-rtp") {
        totals.bytesReceived +=
          num(s.bytesReceived) + num(s.headerBytesReceived);
        totals.packetsReceived += num(s.packetsReceived);
        totals.packetsLost += num(s.packetsLost);
        if (s.kind === "video") {
          totals.framesDecoded += num(s.framesDecoded);
          totals.framesDropped += num(s.framesDropped);
          totals.freezeCount += num(s.freezeCount);
        } else if (s.kind === "audio") {
          totals.concealedSamples += num(s.concealedSamples);
          totals.totalSamples += num(s.totalSamplesReceived);
          if (typeof s.jitter === "number") {
            jitterSum += s.jitter * 1000;
            jitterCount++;
          }
        }
      } else if (s.type === "outbound-rtp") {
        totals.bytesSent += num(s.bytesSent) + num(s.headerBytesSent);
      } else if (
        s.type === "transport" &&
        typeof s.selectedCandidatePairId === "string"
      ) {
        const pair = report.get(s.selectedCandidatePairId) as Stat | undefined;
        if (pair && typeof pair.currentRoundTripTime === "number")
          rttMs = pair.currentRoundTripTime * 1000;
        const local =
          pair &&
          (report.get(pair.localCandidateId as string) as Stat | undefined);
        if (local) {
          const type = local.candidateType;
          candidateType =
            type === "host" ||
            type === "srflx" ||
            type === "prflx" ||
            type === "relay"
              ? type
              : null;
          // A relayed candidate's own protocol is UDP to the TURN server's
          // relay; how the browser reaches TURN is `relayProtocol`.
          const proto = type === "relay" ? local.relayProtocol : local.protocol;
          transport =
            proto === "udp" || proto === "tcp" || proto === "tls"
              ? proto
              : null;
        }
      }
    }

    const d = (k: keyof Totals) => Math.max(0, totals[k] - this.#prev[k]);
    const packets = d("packetsReceived") + d("packetsLost");
    const samples = d("totalSamples");
    this.#prev = totals;
    return {
      at: Date.now(),
      rttMs,
      jitterMs: jitterCount ? jitterSum / jitterCount : null,
      packetLoss: packets ? d("packetsLost") / packets : null,
      framesDecoded: d("framesDecoded"),
      framesDropped: d("framesDropped"),
      freezeCount: d("freezeCount"),
      concealment: samples ? d("concealedSamples") / samples : null,
      bytesReceived: d("bytesReceived"),
      bytesSent: d("bytesSent"),
      candidateType,
      transport,
    };
  }
}

export const qualityOf = (s: StatsSample) =>
  classifyQuality({
    rttMs: s.rttMs,
    packetLoss: s.packetLoss,
    jitterMs: s.jitterMs,
  });
