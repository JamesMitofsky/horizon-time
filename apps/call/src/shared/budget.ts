// The month's video budget (N-11). Cloudflare meters Realtime egress (SFU
// and TURN together) and gives 1,000 GB a month free; the beta budgets 900
// GB of it and keeps the rest as margin for the estimate's error, since
// the counter is built from client stats rather than Cloudflare's meter.

import type { Profile } from "./protocol.ts";

/** Decimal gigabytes. If Cloudflare meters binary gigabytes this is a
 * little stricter than it needs to be, which is the safe side. */
export const GB = 1e9;
export const MONTHLY_BUDGET_BYTES = 900 * GB;
/** Past this share hosts are warned and new calls start on Economy. */
export const WARN_FRACTION = 0.8;

export type BudgetState = "ok" | "warn" | "blocked";

export function budgetState(bytes: number): BudgetState {
  if (bytes >= MONTHLY_BUDGET_BYTES) return "blocked";
  if (bytes >= MONTHLY_BUDGET_BYTES * WARN_FRACTION) return "warn";
  return "ok";
}

/** The billing month a moment falls in, in UTC: `2026-12`. */
export function monthKey(now: number): string {
  const d = new Date(now);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The profile a call starts on, given the month's spend so far. */
export const profileForNewCall = (state: BudgetState): Profile =>
  state === "ok" ? "standard" : "economy";
