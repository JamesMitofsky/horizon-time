const CACHE_PREFIX = "geocode_v1_";
const REQUEST_INTERVAL_MS = 1100;

const queue: Array<() => Promise<void>> = [];
let isProcessing = false;

async function processQueue() {
  if (isProcessing) return;
  isProcessing = true;
  while (queue.length > 0) {
    const task = queue.shift()!;
    await task();
    if (queue.length > 0) {
      await new Promise((r) => setTimeout(r, REQUEST_INTERVAL_MS));
    }
  }
  isProcessing = false;
}

async function fetchGeocode(
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  const key = CACHE_PREFIX + address;

  try {
    const cached = sessionStorage.getItem(key);
    if (cached !== null) {
      return cached === "null"
        ? null
        : (JSON.parse(cached) as { lat: number; lng: number });
    }
  } catch {}

  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`;
    const res = await fetch(url, {
      headers: { "User-Agent": "PersonalBlog/1.0" },
    });
    const data = (await res.json()) as Array<{ lat: string; lon: string }>;
    if (data.length === 0) {
      try {
        sessionStorage.setItem(key, "null");
      } catch {}
      return null;
    }
    const result = {
      lat: parseFloat(data[0].lat),
      lng: parseFloat(data[0].lon),
    };
    try {
      sessionStorage.setItem(key, JSON.stringify(result));
    } catch {}
    return result;
  } catch {
    return null;
  }
}

export function enqueueGeocode(
  address: string,
  onResult: (result: { lat: number; lng: number } | null) => void,
): void {
  const key = CACHE_PREFIX + address;
  try {
    const cached = sessionStorage.getItem(key);
    if (cached !== null) {
      onResult(
        cached === "null"
          ? null
          : (JSON.parse(cached) as { lat: number; lng: number }),
      );
      return;
    }
  } catch {}

  queue.push(async () => {
    const result = await fetchGeocode(address);
    onResult(result);
  });
  processQueue();
}
