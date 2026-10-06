// Lifted from the rosm monorepo (@rosm/core `checkDate.ts`). OSM survey /
// check-date tag helpers, shared there between the Overpass fetch path and the
// browser-side filters. Only the parts the popup needs are copied — the
// recency filter that the live map's controls drove stayed behind.

// OSM tags surveyors use to record when a point was last verified on the ground.
export const CHECK_DATE_KEYS = ["check_date", "survey:date", "checked"];

// Parse an OSM date tag (YYYY, YYYY-MM, or YYYY-MM-DD) to a UTC epoch ms, or
// null if missing/unparseable. Partial dates resolve to their earliest instant.
export function parseCheckDate(raw?: string): number | null {
  if (!raw) return null;
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(raw.trim());
  if (!m) return null;
  const t = Date.UTC(
    Number(m[1]),
    m[2] ? Number(m[2]) - 1 : 0,
    m[3] ? Number(m[3]) : 1,
  );
  return Number.isNaN(t) ? null : t;
}

// Epoch ms of a point's most recent ground verification, or null if never recorded.
export function lastCheckedMs(tags: Record<string, string>): number | null {
  const raw = CHECK_DATE_KEYS.map((k) => tags[k]).find((v) => v != null);
  return parseCheckDate(raw);
}

// Compact "Checked Nd/Nmo/Ny ago" label from the most recent survey date, or
// "Never checked" when none is recorded. `now` is passed in so the caller owns
// the clock (testable, no hidden Date.now()).
export function checkedAgoLabel(
  tags: Record<string, string>,
  now: number,
): string {
  const ms = lastCheckedMs(tags);
  if (ms === null) return "Never checked";
  const days = Math.max(0, Math.floor((now - ms) / 86_400_000));
  if (days === 0) return "Checked today";
  if (days < 30) return `Checked ${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `Checked ${months}mo ago`;
  return `Checked ${Math.floor(days / 365)}y ago`;
}
