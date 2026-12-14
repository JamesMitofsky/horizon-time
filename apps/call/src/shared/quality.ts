// The network quality indicator each participant shows (F-8), from its own
// stats. The thresholds follow the non-functional targets: 250 ms one way
// within a region (N-4), and video degrading before audio past a few
// percent loss (N-10).

import type { Quality } from "./protocol.ts";

export interface QualityInput {
  rttMs: number | null;
  packetLoss: number | null;
  jitterMs: number | null;
}

export function classifyQuality({
  rttMs,
  packetLoss,
  jitterMs,
}: QualityInput): Quality | null {
  if (rttMs === null && packetLoss === null && jitterMs === null) return null;
  const loss = packetLoss ?? 0;
  const rtt = rttMs ?? 0;
  const jitter = jitterMs ?? 0;
  if (loss > 0.08 || rtt > 500 || jitter > 80) return "poor";
  if (loss > 0.02 || rtt > 250 || jitter > 30) return "fair";
  return "good";
}
