import type { APIRoute } from "astro";
import { z } from "zod";
import { RETREAT } from "@/data/retreat";
import { skyFromIcon, type Forecast } from "@/lib/forecast";

// On demand (serverless): the hourly forecast over the retreat's house, from
// the National Weather Service (api.weather.gov), for the retreat page. The
// site asks rather than the reader's browser, so the reader's address goes
// nowhere new, and only ever about the house, never about anyone reading.
export const prerender = false;

const API = "https://api.weather.gov";

/** How long the edge keeps a forecast: the service updates its own about
    hourly, and serves it cacheable for an hour. */
const FRESH_SECONDS = 30 * 60;

const TIMEOUT_MS = 8000;

/** The point's gridded forecast, where its hourly one is to be had. */
const Point = z.object({
  properties: z.object({ forecastHourly: z.url() }),
});

const Hourly = z.object({
  properties: z.object({
    updateTime: z.string(),
    periods: z.array(
      z.object({
        startTime: z.string(),
        endTime: z.string(),
        isDaytime: z.boolean(),
        temperature: z.number(),
        temperatureUnit: z.enum(["F", "C"]),
        probabilityOfPrecipitation: z
          .object({ value: z.number().nullable() })
          .nullish(),
        shortForecast: z.string(),
        icon: z.string().nullish(),
      }),
    ),
  }),
});

export const GET: APIRoute = async ({ request }) => {
  /* The service asks every caller to say who it is, and refuses one that
     doesn't; the site's own address says it. */
  const headers = {
    Accept: "application/geo+json",
    "User-Agent": `(Horizon Time, ${new URL(request.url).origin})`,
  };
  const get = async (url: string) => {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.json();
  };

  try {
    const { latitude, longitude } = RETREAT.place;
    /* The service takes four decimal places at most. */
    const point = Point.parse(
      await get(`${API}/points/${latitude.toFixed(4)},${longitude.toFixed(4)}`),
    );
    const hourly = Hourly.parse(
      await get(`${point.properties.forecastHourly}?units=us`),
    );

    const forecast: Forecast = {
      updated: new Date(hourly.properties.updateTime).toISOString(),
      hours: hourly.properties.periods.map((period) => ({
        start: new Date(period.startTime).toISOString(),
        end: new Date(period.endTime).toISOString(),
        daytime: period.isDaytime,
        temperature: Math.round(
          period.temperatureUnit === "F"
            ? period.temperature
            : (period.temperature * 9) / 5 + 32,
        ),
        forecast: period.shortForecast,
        precipitation: period.probabilityOfPrecipitation?.value ?? null,
        sky: skyFromIcon(period.icon ?? null),
      })),
    };

    return Response.json(forecast, {
      headers: {
        "Cache-Control": `public, max-age=0, s-maxage=${FRESH_SECONDS}, stale-while-revalidate=${FRESH_SECONDS * 2}`,
      },
    });
  } catch (error) {
    console.error("The retreat's forecast could not be had:", error);
    return new Response(null, {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
};
