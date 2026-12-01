package com.ordinaryshapes.horizontimekit

import java.time.Instant

/**
 * One half of a sun cycle: daytime, sunrise to sunset, or nighttime, sunset to
 * the next sunrise. The iOS widgets' ring and wave are drawn through it.
 */
data class SunPhase(
  val start: Instant,
  val end: Instant,
  val startCrossing: HorizonCrossing,
  val endCrossing: HorizonCrossing,
) {
  /** Sunrise to sunset. */
  val isDaytime: Boolean
    get() = startCrossing == HorizonCrossing.SUNRISE

  /** How far through the phase `instant` is, 0–1. */
  fun progress(instant: Instant): Double =
    (start.secondsUntil(instant) / start.secondsUntil(end)).coerceIn(0.0, 1.0)

  companion object {
    /**
     * The half of `cycle` that `instant` falls in. An instant at sunset starts
     * the night, as the reading there is `0:00 pastset`.
     */
    fun of(cycle: SunCycle, instant: Instant): SunPhase {
      val isDaytime = instant.isBefore(cycle.sunset)
      return SunPhase(
        start = if (isDaytime) cycle.sunrise else cycle.sunset,
        end = if (isDaytime) cycle.sunset else cycle.nextSunrise,
        startCrossing = if (isDaytime) HorizonCrossing.SUNRISE else HorizonCrossing.SUNSET,
        endCrossing = if (isDaytime) HorizonCrossing.SUNSET else HorizonCrossing.SUNRISE,
      )
    }

    /** The phase `instant` falls in at a place, or null where no sun cycle holds it, as in polar day or night. */
    fun containing(instant: Instant, coordinates: HorizonCoordinates): SunPhase? =
      SunCycle.containing(instant, coordinates)?.let { of(it, instant) }
  }
}
