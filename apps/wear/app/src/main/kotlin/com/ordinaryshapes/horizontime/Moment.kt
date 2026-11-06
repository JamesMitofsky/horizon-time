package com.ordinaryshapes.horizontime

import com.ordinaryshapes.horizontime.core.HorizonCoordinates
import com.ordinaryshapes.horizontime.core.HorizonTime
import com.ordinaryshapes.horizontime.core.SunPhase

/**
 * Horizon Time at one instant where the person is, as the face and the
 * complications both show it: the reading, its flipside, and the daytime or
 * nighttime the instant falls in, or what's missing for them. The Apple
 * Watch app's `Moment`, in Kotlin.
 */
class Moment(
  /** Unix milliseconds. */
  val instant: Long,
  /** Null until the app has found where the person is. */
  val place: HorizonCoordinates?,
) {
  /** Null without a place, or where the sun doesn't cross the horizon around [instant]. */
  val reading: HorizonTime? = place?.let { HorizonTime.at(instant, it) }

  /** The reading's other half: the same instant counted the other way. Null wherever [reading] is. */
  val flipside: HorizonTime? = place?.let { HorizonTime.flipside(instant, it) }

  /** The daytime or nighttime [instant] falls in, which the ring fills through. */
  val phase: SunPhase? = place?.let { SunPhase.containing(instant, it) }

  /** How far through [phase] the instant is, 0–1, or 0 without one. */
  val progress: Double
    get() = phase?.progress(instant) ?: 0.0

  /**
   * When either reading's text next changes: each ticks on its own minute,
   * counted from or to its own crossing. Null without a reading.
   */
  val changesAt: Long?
    get() = listOfNotNull(reading?.changesAt, flipside?.changesAt).minOrNull()

  companion object {
    /**
     * Where previews, and the complication picker before the app has found
     * the person, read the sun: Lyon, as the iOS widget's do.
     */
    val SAMPLE_PLACE = HorizonCoordinates(45.76, 4.84)

    /**
     * How often the sky moves on where neither reading changes, because the
     * sun doesn't cross the horizon there.
     */
    const val SKY_STEP_MS = 5 * 60_000L
  }
}
