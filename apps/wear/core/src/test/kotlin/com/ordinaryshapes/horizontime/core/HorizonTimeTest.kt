package com.ordinaryshapes.horizontime.core

import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.Test

/**
 * What the fixtures never land on, as the Swift port's HorizonTimeKitTests
 * check it: the ties at crossings and midpoints, and that `changesAt` is
 * exactly where each reading's text changes.
 */
class HorizonTimeTest {
  private val lyon = HorizonCoordinates(45.76, 4.84)
  private val tromso = HorizonCoordinates(69.6492, 18.9553)

  private fun cycle(month: Int, day: Int = 1): SunCycle =
    assertNotNull(SunCycle.on(CalendarDate(2026, month, day), lyon))

  private fun midday(cycle: SunCycle): Long = cycle.sunrise + (cycle.sunset - cycle.sunrise) / 2

  /** A crossing reads as 0:00 past it, not as a countdown to the next one. */
  @Test
  fun crossingReadsAsElapsedZero() {
    val cycle = cycle(10, 9)
    val atSunrise = assertNotNull(HorizonTime.at(cycle.sunrise, lyon))
    assertEquals(HorizonLabel.PASTRISE, atSunrise.label)
    assertEquals("0:00 pastrise", atSunrise.text)
    val atSunset = assertNotNull(HorizonTime.at(cycle.sunset, lyon))
    assertEquals(HorizonLabel.PASTSET, atSunset.label)
    assertEquals(0, atSunset.seconds)
  }

  @Test
  fun middayIsWhereTheReadingSwitchesToTilset() {
    for (month in 1..12) {
      val cycle = cycle(month)
      assertEquals(HorizonLabel.PASTRISE, HorizonTime.at(midday(cycle) - 1000, lyon)?.label)
      assertEquals(HorizonLabel.TILSET, HorizonTime.at(midday(cycle) + 1000, lyon)?.label)
    }
  }

  @Test
  fun containingFindsTheCycleBracketingAnInstant() {
    val cycle = cycle(10, 9)
    // Just before the next sunrise is still this cycle's night...
    assertEquals(cycle, SunCycle.containing(cycle.nextSunrise - 60_000, lyon))
    // ...and the next sunrise starts the next one.
    assertEquals(CalendarDate(2026, 10, 10), SunCycle.containing(cycle.nextSunrise, lyon)?.date)
    assertEquals(cycle, SunCycle.containing(cycle.sunrise, lyon))
  }

  @Test
  fun polarNightHasNoCycle() {
    assertNull(SunCycle.on(CalendarDate(2026, 12, 21), tromso))
    assertNull(HorizonTime.at(1_798_200_000_000, tromso))
    assertNull(HorizonTime.flipside(1_798_200_000_000, tromso))
    assertNull(SunPhase.containing(1_797_854_400_000, tromso))
  }

  /**
   * `5:18 pastset` has `tilrise` for its flipside, counted to the night's
   * other end, so the two run to the whole night.
   */
  @Test
  fun flipsideCountsToTheOtherEndOfThePhase() {
    val cycle = cycle(10, 9)
    val moment = cycle.sunset + (5 * 3600 + 18 * 60) * 1000L + 500
    val reading = assertNotNull(HorizonTime.at(moment, lyon))
    val flipside = assertNotNull(HorizonTime.flipside(moment, lyon))
    assertEquals("5:18 pastset", reading.text)
    assertEquals(HorizonLabel.TILRISE, flipside.label)
    assertEquals(HorizonDirection.COUNTDOWN, flipside.direction)
    assertEquals(HorizonCrossing.SUNRISE, flipside.crossingKind)
    assertEquals(cycle.nextSunrise, flipside.crossing)
    val untilSunrise = (cycle.nextSunrise - moment) / 1000
    assertEquals(untilSunrise, flipside.seconds)
    val minutes = untilSunrise / 60 % 60
    assertEquals("${untilSunrise / 3600}:${if (minutes < 10) "0" else ""}$minutes", flipside.display)
  }

  /**
   * Through both phases all year, the flipside is the other crossing of the
   * reading's phase, counted the other way, and the two add up to the phase.
   */
  @Test
  fun flipsideIsTheOtherHalfOfThePair() {
    for (month in 1..12) {
      val cycle = cycle(month)
      for ((start, end) in listOf(cycle.sunrise to cycle.sunset, cycle.sunset to cycle.nextSunrise)) {
        val length = end - start
        for (sixteenth in 0 until 16) {
          val moment = start + length * sixteenth / 16 + 500
          val reading = assertNotNull(HorizonTime.at(moment, lyon))
          val flipside = assertNotNull(HorizonTime.flipside(moment, lyon))
          assertNotEquals(reading.direction, flipside.direction, "$moment")
          assertNotEquals(reading.crossingKind, flipside.crossingKind, "$moment")
          val isElapsed = reading.direction == HorizonDirection.ELAPSED
          assertEquals(if (isElapsed) start else end, reading.crossing, "$moment")
          assertEquals(if (isElapsed) end else start, flipside.crossing, "$moment")
          // Each floors its own seconds, so together they can fall one short.
          val whole = length / 1000
          assertTrue(
            reading.seconds + flipside.seconds in whole - 1..whole,
            "${reading.text} + ${flipside.text} at $moment is not ${whole}s",
          )
        }
      }
    }
  }

  /**
   * Both readings hold their text up to `changesAt` and change there: on
   * their own minute ticks, past the phase's midpoint, and at the crossings.
   */
  @Test
  fun bothReadingsChangeExactlyAtChangesAt() {
    val cycle = cycle(10, 9)
    val length = cycle.nextSunrise - cycle.sunrise
    val moments = mutableListOf<Long>()
    for (part in 0 until 32) {
      for (offset in listOf(0L, 500L, 17_300L, 59_999L)) {
        moments += cycle.sunrise + length * part / 32 + offset
      }
    }
    // The midpoints themselves, where ties are decided, and just before.
    for ((start, end) in listOf(cycle.sunrise to cycle.sunset, cycle.sunset to cycle.nextSunrise)) {
      val midpoint = start + (end - start) / 2
      moments += listOf(midpoint, midpoint - 1, midpoint - 10_000)
    }
    // Whole minutes before each crossing, where a count down leaves a minute
    // at the same instant the flipside's count up reaches one, and the last
    // millisecond before, where only the crossing itself changes either.
    for (crossing in listOf(cycle.sunset, cycle.nextSunrise)) {
      moments += listOf(crossing - 120_000, crossing - 1)
    }

    val readers = listOf(HorizonTime::at, HorizonTime::flipside)
    for (moment in moments) {
      for (read in readers) {
        val now = assertNotNull(read(moment, lyon))
        assertTrue(now.changesAt > moment, "$moment")
        assertEquals(now.text, read(now.changesAt - 1, lyon)?.text, "$moment")
        assertNotEquals(now.text, read(now.changesAt, lyon)?.text, "$moment")
      }
    }
  }

  /** Daytime runs sunrise to sunset and nighttime on to the next sunrise; sunset starts the night, as `0:00 pastset` does. */
  @Test
  fun phasesSplitTheCycleAtSunset() {
    val cycle = cycle(6, 21)
    val day = SunPhase.of(cycle, midday(cycle))
    assertTrue(day.isDaytime)
    assertEquals(cycle.sunrise, day.start)
    assertEquals(cycle.sunset, day.end)

    val night = SunPhase.of(cycle, cycle.sunset)
    assertFalse(night.isDaytime)
    assertEquals(cycle.sunset, night.start)
    assertEquals(cycle.nextSunrise, night.end)
    assertEquals(HorizonCrossing.SUNRISE, night.endCrossing)
  }

  /** The ring starts empty at each crossing, is half full where the reading turns, and never leaves 0–1. */
  @Test
  fun progressRunsFromEmptyToFull() {
    val cycle = cycle(12, 21)
    val day = SunPhase.of(cycle, cycle.sunrise)
    assertEquals(0.0, day.progress(cycle.sunrise))
    assertEquals(0.5, day.progress(midday(cycle)), 1e-6)
    assertEquals(1.0, day.progress(cycle.sunset))
    assertEquals(0.0, day.progress(cycle.sunrise - 60_000))
    assertEquals(1.0, day.progress(cycle.sunset + 60_000))
  }

  @Test
  fun containingPhaseAgreesWithTheReading() {
    for (month in 1..12) {
      val cycle = cycle(month, 10)
      for (instant in cycle.sunrise until cycle.nextSunrise step 37 * 60_000L) {
        val phase = assertNotNull(SunPhase.containing(instant, lyon))
        val reading = assertNotNull(HorizonTime.at(instant, lyon))
        // The reading names the phase's own crossing on each side of its
        // middle: the one just passed, then the one to come.
        val expected = if (phase.progress(instant) <= 0.5) phase.startCrossing else phase.endCrossing
        assertEquals(expected, reading.crossingKind, "$instant")
      }
    }
  }
}
