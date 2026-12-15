/**
 * The site's own API answers, as its pages read them: each checked as it
 * arrives rather than taken to be this build's shape, since a page can
 * outlive a deploy and an edge cache can hand it an answer from another
 * (the forecast is kept at the edge for half an hour). `zod/mini`, not
 * `zod`, so a page carrying one of these carries a few kilobytes, not the
 * whole library; the server routes use `zod` for what they fetch.
 */
import { HorizonCoordinatesSchema } from "@horizon-time/core";
import * as z from "zod/mini";
import type { Forecast } from "./forecast";

/** pages/api/retreat-forecast. */
export const ForecastReply: z.ZodMiniType<Forecast> = z.object({
  updated: z.string(),
  hours: z.array(
    z.object({
      start: z.string(),
      end: z.string(),
      daytime: z.boolean(),
      temperature: z.number(),
      forecast: z.string(),
      precipitation: z.nullable(z.number()),
      sky: z.enum([
        "clear",
        "partly",
        "cloudy",
        "rain",
        "snow",
        "storm",
        "fog",
        "wind",
      ]),
    }),
  ),
});

/** pages/api/approximate-location (lib/request-location's
    `RequestLocation`). */
export const ApproximateLocationReply = z.extend(HorizonCoordinatesSchema, {
  city: z.nullable(z.string()),
});
