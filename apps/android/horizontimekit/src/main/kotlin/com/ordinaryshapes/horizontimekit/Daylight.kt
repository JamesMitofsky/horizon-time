package com.ordinaryshapes.horizontimekit

import java.time.Instant

/**
 * Day, golden hour, twilight and night, by where the sun is: day while it's
 * more than 6° above the horizon, golden hour from there down to the horizon,
 * twilight from there down to the end of nautical twilight, 12° below it, and
 * night under that. The boundaries are where `SunCalc` takes its crossings —
 * Horizon Time's own sunrise and sunset, and `getTimes`' golden hour and
 * nautical dawn and dusk — so golden hour gives way to twilight exactly at the
 * crossings the timeline marks.
 *
 * The light turns on both sides of a crossing, then, but not evenly: the sun
 * takes as long as it really does to cover each stretch. In Lyon in October
 * that's about 40 minutes of golden hour and an hour of twilight; near the
 * poles each runs for hours, a summer night where the sun never sinks 12° is
 * all twilight, and a winter's day where it never climbs 6° is all golden hour.
 */
object Daylight {
  enum class Phase {
    DAY,
    GOLDEN_HOUR,
    TWILIGHT,
    NIGHT,
  }

  /** A stretch of time in one phase. */
  data class Zone(val phase: Phase, val interval: TimeSpan)

  /** Each phase but night, from the top, with the elevation the sun has to be above for it. */
  private val floors =
    listOf(
      Phase.DAY to SunCalc.GOLDEN_HOUR_ANGLE,
      Phase.GOLDEN_HOUR to SunCalc.SUNRISE_ANGLE,
      Phase.TWILIGHT to SunCalc.NAUTICAL_ANGLE,
    )

  /** The phase at `instant`. */
  fun phase(instant: Instant, coordinates: HorizonCoordinates): Phase {
    val elevation = SunCalc.altitude(epochMs(instant), coordinates.latitude, coordinates.longitude)
    return floors.firstOrNull { elevation > it.second }?.first ?: Phase.NIGHT
  }

  /** `interval` cut into its phases, in order, each ending where the next begins; none for an empty interval. */
  fun zones(interval: TimeSpan, coordinates: HorizonCoordinates): List<Zone> {
    val start = epochMs(interval.start)
    val end = epochMs(interval.end)
    // Every crossing of any floor on the solar days the interval touches, with
    // a day to spare either side: wherever the phase can change.
    val cuts = HashSet<Double>()
    var day = start - SunCalc.DAY_MS
    while (day <= end + SunCalc.DAY_MS) {
      for ((_, angle) in floors) {
        val times = SunCalc.crossings(day, coordinates.latitude, coordinates.longitude, angle)
        for (cut in listOfNotNull(times.rise, times.set)) {
          if (start < cut && cut < end) cuts.add(cut)
        }
      }
      day += SunCalc.DAY_MS
    }
    val edges = ArrayList<Double>(cuts.size + 2)
    edges.add(start)
    edges.addAll(cuts.sorted())
    edges.add(end)

    val zones = ArrayList<Zone>()
    for (i in 0 until edges.size - 1) {
      val from = edges[i]
      val to = edges[i + 1]
      if (from >= to) continue
      // Between two crossings the phase holds, so its middle tells it.
      val phase = phase(instant((from + to) / 2), coordinates)
      val last = zones.lastOrNull()
      if (last != null && last.phase == phase) {
        zones[zones.size - 1] = Zone(phase, TimeSpan(last.interval.start, instant(to)))
      } else {
        zones.add(Zone(phase, TimeSpan(instant(from), instant(to))))
      }
    }
    return zones
  }
}
