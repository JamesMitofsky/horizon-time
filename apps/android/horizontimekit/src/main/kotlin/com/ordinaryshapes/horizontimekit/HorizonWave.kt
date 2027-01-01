package com.ordinaryshapes.horizontimekit

import java.time.Instant
import kotlin.math.PI
import kotlin.math.sin

/**
 * The sun's cycle as one cycle of a sine through the horizon, with the
 * crossing the reading names in the middle: a sunset with the day to its left
 * and the night to its right, or a sunrise the other way round. Each half of
 * the sun's cycle takes half the width, whatever its length, so the crests
 * fall at the middle of the day and of the night, exactly where the reading
 * turns from counting up from one crossing to counting down to the next.
 * That's where the wave turns over to centre the next crossing, and `now`,
 * which never strays more than a quarter of the width from the middle, steps
 * from one crest to the other.
 *
 * The iOS wave widget's `Wave` (`apps/ios/HorizonTimeWidget/HorizonWaveWidget.swift`),
 * here so the Android clock can draw the same wave and the JVM can test it.
 */
data class HorizonWave(
  /** The crossing in the middle. */
  val crossing: HorizonCrossing,
  /** Where now is, as a fraction of the width: 0.25–0.75. */
  val now: Double,
) {
  /**
   * The wave's height at `x`, a fraction of the width, from −1 to 1: above
   * the horizon, positive, while the sun is up, and below it while it's down.
   */
  fun height(x: Double): Double = sin(2 * PI * x) * (if (crossing == HorizonCrossing.SUNSET) 1.0 else -1.0)

  companion object {
    /** The wave for `instant` in `phase`, the half of the sun's cycle it falls in. */
    fun of(phase: SunPhase, instant: Instant): HorizonWave {
      val progress = phase.progress(instant)
      // The nearer crossing, as the reading names it: a tie goes to the one
      // just passed.
      return if (progress <= 0.5) {
        HorizonWave(phase.startCrossing, 0.5 + progress / 2)
      } else {
        HorizonWave(phase.endCrossing, 0.5 - (1 - progress) / 2)
      }
    }

    /** The wave at a place, or null where the sun doesn't cross the horizon, as in polar day or night. */
    fun at(instant: Instant, coordinates: HorizonCoordinates): HorizonWave? =
      SunPhase.containing(instant, coordinates)?.let { of(it, instant) }
  }
}
