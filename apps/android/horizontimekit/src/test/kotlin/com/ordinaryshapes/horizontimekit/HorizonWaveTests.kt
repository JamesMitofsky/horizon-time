package com.ordinaryshapes.horizontimekit

import java.time.Duration
import java.time.Instant
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

// The wave the clock draws, held to the reading it stands beside: the
// crossing in the middle is the one the reading names, and the dot is above
// the horizon exactly while the sun is.

private val waveLyon = HorizonCoordinates(45.76, 4.84)
private val waveSydney = HorizonCoordinates(-33.8688, 151.2093)
private val waveTromso = HorizonCoordinates(69.6492, 18.9553)

class HorizonWaveTests {
  /** At a crossing the wave centres it, with now on the horizon. */
  @Test
  fun crossingsSitInTheMiddle() {
    val cycle = assertNotNull(SunCycle.on(CalendarDate(2026, 10, 9), waveLyon))
    assertEquals(HorizonWave(HorizonCrossing.SUNRISE, 0.5), HorizonWave.at(cycle.sunrise, waveLyon))
    assertEquals(HorizonWave(HorizonCrossing.SUNSET, 0.5), HorizonWave.at(cycle.sunset, waveLyon))
  }

  /** The middle of the day and of the night are the crest and the trough. */
  @Test
  fun middlesAreTheCrestAndTrough() {
    val cycle = assertNotNull(SunCycle.on(CalendarDate(2026, 6, 21), waveLyon))
    val noon = assertNotNull(HorizonWave.at(cycle.sunrise.midpoint(cycle.sunset), waveLyon))
    assertEquals(1.0, noon.height(noon.now), 1e-9)
    val midnight = assertNotNull(HorizonWave.at(cycle.sunset.midpoint(cycle.nextSunrise), waveLyon))
    assertEquals(-1.0, midnight.height(midnight.now), 1e-9)
  }

  /**
   * Through whole cycles, in both hemispheres and every month: the crossing
   * in the middle is the reading's, now stays within a quarter of the width
   * of it, and now is above the horizon exactly while the sun is up.
   */
  @Test
  fun agreesWithTheReading() {
    val step = Duration.ofMinutes(7)
    for (place in listOf(waveLyon, waveSydney)) {
      for (month in 1..12) {
        val cycle = assertNotNull(SunCycle.on(CalendarDate(2026, month, 1), place))
        val middles = listOf(cycle.sunrise.midpoint(cycle.sunset), cycle.sunset.midpoint(cycle.nextSunrise))
        var instant = cycle.sunrise.plusSeconds(30)
        while (instant.isBefore(cycle.nextSunrise)) {
          // A tie at a middle goes to the crossing passed, in whole
          // milliseconds for the reading and in seconds for the wave.
          if (middles.none { abs(it.secondsUntil(instant)) < 1 }) {
            val wave = assertNotNull(HorizonWave.at(instant, place), "$instant")
            val reading = assertNotNull(HorizonTime.at(instant, place), "$instant")
            assertEquals(reading.crossingKind, wave.crossing, "$instant")
            assertTrue(wave.now in 0.25..0.75, "$instant: ${wave.now}")
            val sunUp = instant.isBefore(cycle.sunset)
            assertEquals(sunUp, wave.height(wave.now) > 0, "$instant: ${wave.height(wave.now)}")
          }
          instant = instant.plus(step)
        }
      }
    }
  }

  /** In polar night there's no crossing to centre, as there's no reading. */
  @Test
  fun noWaveInPolarNight() {
    val instant = Instant.ofEpochSecond(1_798_200_000)
    assertNull(HorizonWave.at(instant, waveTromso))
    assertNull(HorizonTime.at(instant, waveTromso))
  }
}
