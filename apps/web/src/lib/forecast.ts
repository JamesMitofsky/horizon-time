/**
 * An hourly weather forecast, as the site serves it (pages/api/retreat-forecast)
 * from the National Weather Service's, and how much of it falls over a stretch
 * of time. Kept free of the fetching and its schema, so a page reading it
 * carries neither.
 */

/** The kind of sky an hour has, for its glyph: what the National Weather
    Service's icon code for the hour comes to. */
export type ForecastSky =
  "clear" | "partly" | "cloudy" | "rain" | "snow" | "storm" | "fog" | "wind";

export interface ForecastHour {
  /** ISO 8601 instants. */
  start: string;
  end: string;
  daytime: boolean;
  /** °F. */
  temperature: number;
  /** `Mostly Cloudy`, as the forecast words it. */
  forecast: string;
  /** Percent chance of rain or snow, or null where none is given. */
  precipitation: number | null;
  sky: ForecastSky;
}

export interface Forecast {
  /** When the forecast was last updated, as an ISO 8601 instant. */
  updated: string;
  hours: ForecastHour[];
}

/** The weather over a stretch of time. */
export interface StretchForecast {
  /** °F, the coolest and warmest of its hours. */
  low: number;
  high: number;
  /** Its first hour's words and sky, which is when people set out. */
  forecast: string;
  sky: ForecastSky;
  daytime: boolean;
  /** The highest chance of rain or snow over it, or null where it is below
      `PRECIPITATION_WORTH_SAYING` or not given. */
  precipitation: number | null;
}

/** A chance of rain or snow, in percent, below which a forecast says
    nothing of it: the hourly forecast gives 1% to many a dry hour, and the
    National Weather Service's own written forecasts leave out anything
    under 20%. */
const PRECIPITATION_WORTH_SAYING = 10;

/** The forecast over `[from, to)`, or null where none of it is forecast:
    hours already past, or further off than the forecast reaches. */
export function forecastOver(
  { hours }: Forecast,
  from: Date,
  to: Date,
): StretchForecast | null {
  const over = hours.filter(
    ({ start, end }) =>
      Date.parse(start) < to.getTime() && Date.parse(end) > from.getTime(),
  );
  if (!over.length) return null;
  const temperatures = over.map((h) => h.temperature);
  const chances = over.flatMap((h) =>
    h.precipitation === null ? [] : [h.precipitation],
  );
  const chance = chances.length ? Math.max(...chances) : 0;
  const [first] = over;
  return {
    low: Math.min(...temperatures),
    high: Math.max(...temperatures),
    forecast: first.forecast,
    sky: first.sky,
    daytime: first.daytime,
    precipitation: chance >= PRECIPITATION_WORTH_SAYING ? chance : null,
  };
}

/**
 * The sky an hour's icon shows, from the code in its address
 * (`…/icons/land/night/rain_showers,40?size=small`): the first condition
 * after the time of day, without the chance that can follow it. The codes are
 * the National Weather Service's own (api.weather.gov/icons); any it adds
 * later fall back to cloud.
 */
export function skyFromIcon(icon: string | null): ForecastSky {
  const code = icon?.match(/\/icons\/land\/(?:day|night)\/([a-z_]+)/)?.[1];
  if (!code) return "cloudy";
  if (code.startsWith("wind_")) return "wind";
  if (code === "skc" || code === "few" || code === "hot" || code === "cold")
    return "clear";
  /* Broken cloud is the forecast's "Mostly Cloudy", which shows more cloud
     than sun. */
  if (code === "sct") return "partly";
  if (code === "bkn" || code === "ovc") return "cloudy";
  if (
    code.startsWith("tsra") ||
    ["tornado", "hurricane", "tropical_storm"].includes(code)
  )
    return "storm";
  if (/snow|sleet|fzra|blizzard/.test(code)) return "snow";
  if (code.startsWith("rain")) return "rain";
  if (["fog", "haze", "smoke", "dust"].includes(code)) return "fog";
  return "cloudy";
}
