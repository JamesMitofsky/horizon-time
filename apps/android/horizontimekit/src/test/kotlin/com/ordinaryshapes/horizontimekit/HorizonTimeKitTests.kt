package com.ordinaryshapes.horizontimekit

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.math.abs
import kotlin.math.floor
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

// The iOS port's HorizonTimeKitTests, ported test for test, so both ports are
// held to the same behaviour beyond what the fixtures pin down.

private val lyon = HorizonCoordinates(45.76, 4.84)
private val sydney = HorizonCoordinates(-33.8688, 151.2093)
private val tromso = HorizonCoordinates(69.6492, 18.9553)
private val paris = ZoneId.of("Europe/Paris")
private val oslo = ZoneId.of("Europe/Oslo")
private val sydneyZone = ZoneId.of("Australia/Sydney")

private fun cycle(date: CalendarDate, place: HorizonCoordinates = lyon): SunCycle =
  assertNotNull(SunCycle.on(date, place), "no cycle on $date")

class HorizonTimeTests {
  /** A crossing reads as 0:00 past it, not as a countdown to the next one. */
  @Test
  fun crossingReadsAsElapsedZero() {
    val cycle = cycle(CalendarDate(2026, 10, 9))
    val atSunrise = assertNotNull(HorizonTime.at(cycle.sunrise, lyon))
    assertEquals(HorizonLabel.PASTRISE, atSunrise.label)
    assertEquals("0:00 pastrise", atSunrise.text)
    val atSunset = assertNotNull(HorizonTime.at(cycle.sunset, lyon))
    assertEquals(HorizonLabel.PASTSET, atSunset.label)
    assertEquals(0, atSunset.seconds)
  }

  /** Every gutter mark is what a reading at that instant would say. */
  @Test
  fun hourMarksAgreeWithReadings() {
    for (place in listOf(lyon, sydney)) {
      for (month in 1..12) {
        val cycle = cycle(CalendarDate(2026, month, 1), place)
        val marks = cycle.hourMarks
        assertFalse(marks.isEmpty())
        assertEquals(marks.sortedBy { it.instant }, marks)
        for (mark in marks) {
          assertTrue(mark.instant in cycle.interval)
          val reading = assertNotNull(HorizonTime.at(mark.instant, place))
          assertEquals(mark.label, reading.label, "$mark")
          assertEquals(mark.hours * 3600, reading.seconds, "$mark")
        }
        // Each label appears, in the cycle's order.
        val order = ArrayList<HorizonLabel>()
        for (mark in marks) if (order.lastOrNull() != mark.label) order.add(mark.label)
        assertEquals(HorizonLabel.entries.toList(), order)
      }
    }
  }

  @Test
  fun middayIsWhereTheReadingSwitchesToTilset() {
    for (month in 1..12) {
      val cycle = cycle(CalendarDate(2026, month, 1))
      assertEquals(HorizonLabel.PASTRISE, HorizonTime.at(cycle.midday.minusSeconds(1), lyon)?.label)
      assertEquals(HorizonLabel.TILSET, HorizonTime.at(cycle.midday.plusSeconds(1), lyon)?.label)
    }
  }

  @Test
  fun containingFindsTheCycleBracketingAnInstant() {
    val cycle = cycle(CalendarDate(2026, 10, 9))
    // Just before the next sunrise is still this cycle's night...
    assertEquals(cycle, SunCycle.containing(cycle.nextSunrise.minusSeconds(60), lyon))
    // ...and the next sunrise starts the next one.
    assertEquals(CalendarDate(2026, 10, 10), SunCycle.containing(cycle.nextSunrise, lyon)?.date)
    assertEquals(cycle, SunCycle.containing(cycle.sunrise, lyon))
  }

  @Test
  fun polarNightHasNoCycle() {
    assertNull(SunCycle.on(CalendarDate(2026, 12, 21), tromso))
    assertNull(HorizonTime.at(Instant.ofEpochSecond(1_798_200_000), tromso))
    assertNull(HorizonTime.flipside(Instant.ofEpochSecond(1_798_200_000), tromso))
  }

  /**
   * `5:18 pastset` has `tilrise` for its flipside, counted to the night's other
   * end, so the two run to the whole night.
   */
  @Test
  fun flipsideCountsToTheOtherEndOfThePhase() {
    val cycle = cycle(CalendarDate(2026, 10, 9))
    val moment = cycle.sunset.plusSecondsDouble(5 * 3600 + 18 * 60 + 0.5)
    val reading = assertNotNull(HorizonTime.at(moment, lyon))
    val flipside = assertNotNull(HorizonTime.flipside(moment, lyon))
    assertEquals("5:18 pastset", reading.text)
    assertEquals(HorizonLabel.TILRISE, flipside.label)
    assertEquals(HorizonDirection.COUNTDOWN, flipside.direction)
    assertEquals(HorizonCrossing.SUNRISE, flipside.crossingKind)
    assertEquals(cycle.nextSunrise, flipside.crossing)
    val untilSunrise = floor(moment.secondsUntil(cycle.nextSunrise)).toInt()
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
      val cycle = cycle(CalendarDate(2026, month, 1))
      for ((start, end) in listOf(cycle.sunrise to cycle.sunset, cycle.sunset to cycle.nextSunrise)) {
        val length = start.secondsUntil(end)
        for (step in 0 until 16) {
          val moment = start.plusSecondsDouble(step / 16.0 * length + 0.5)
          val reading = assertNotNull(HorizonTime.at(moment, lyon))
          val flipside = assertNotNull(HorizonTime.flipside(moment, lyon))
          assertNotEquals(reading.direction, flipside.direction, "$moment")
          assertNotEquals(reading.crossingKind, flipside.crossingKind, "$moment")
          val elapsed = reading.direction == HorizonDirection.ELAPSED
          assertEquals(if (elapsed) start else end, reading.crossing, "$moment")
          assertEquals(if (elapsed) end else start, flipside.crossing, "$moment")
          // Each floors its own seconds, so together they can fall one short.
          val whole = floor(length).toInt()
          assertTrue(
            reading.seconds + flipside.seconds in (whole - 1)..whole,
            "${reading.text} + ${flipside.text} at $moment is not ${whole}s",
          )
        }
      }
    }
  }

  /**
   * Both readings hold their text up to `changesAt` and change there: on their
   * own minute ticks, past the phase's midpoint, and at the crossings.
   */
  @Test
  fun bothReadingsChangeExactlyAtChangesAt() {
    val cycle = cycle(CalendarDate(2026, 10, 9))
    val length = cycle.sunrise.secondsUntil(cycle.nextSunrise)
    val moments = ArrayList<Instant>()
    for (step in 0 until 32) {
      for (offset in listOf(0.0, 0.5, 17.3, 59.999)) {
        moments.add(cycle.sunrise.plusSecondsDouble(step / 32.0 * length + offset))
      }
    }
    // The midpoints themselves, where ties are decided, and just before.
    for ((start, end) in listOf(cycle.sunrise to cycle.sunset, cycle.sunset to cycle.nextSunrise)) {
      val midpoint = start.midpoint(end)
      moments += listOf(midpoint, midpoint.minusMillis(1), midpoint.minusSeconds(10))
    }
    // Whole minutes before each crossing, where a count down leaves a minute at
    // the same instant the flipside's count up reaches one, and the last
    // millisecond before, where only the crossing itself changes either.
    for (crossing in listOf(cycle.sunset, cycle.nextSunrise)) {
      moments += listOf(crossing.minusSeconds(120), crossing.minusMillis(1))
    }

    val readers: List<(Instant, HorizonCoordinates) -> HorizonTime?> =
      listOf({ m, c -> HorizonTime.at(m, c) }, { m, c -> HorizonTime.flipside(m, c) })
    for (moment in moments) {
      for (read in readers) {
        val now = assertNotNull(read(moment, lyon))
        assertTrue(now.changesAt.isAfter(moment))
        val held = assertNotNull(read(now.changesAt.minusMillis(1), lyon))
        assertEquals(now.text, held.text, "$moment")
        val then = assertNotNull(read(now.changesAt, lyon))
        assertNotEquals(now.text, then.text, "$moment")
      }
    }
  }
}

class CalendarDateTests {
  /** Agrees with java.time's proleptic Gregorian calendar, both ways. */
  @Test
  fun civilDaysMatchesJavaTime() {
    var days = -135_140
    while (days <= 200_000) {
      val date = LocalDate.ofEpochDay(days.toLong())
      val civil = CalendarDate.of(date)
      assertEquals(days, civil.civilDays)
      assertEquals(civil, CalendarDate.fromCivilDays(days))
      days += 997
    }
  }

  /** Before 1582 the count stays proleptic Gregorian. Values from JavaScript's `Date.UTC`. */
  @Test
  fun civilDaysIsProlepticGregorianLikeJavaScript() {
    val cases =
      listOf(
        CalendarDate(1000, 1, 1) to -354_285,
        CalendarDate(1490, 8, 21) to -175_084,
        CalendarDate(1582, 10, 4) to -141_438,
        CalendarDate(1600, 1, 1) to -135_140,
      )
    for ((date, days) in cases) {
      assertEquals(days, date.civilDays, "$date")
      assertEquals(date, CalendarDate.fromCivilDays(days))
    }
  }

  @Test
  fun addingDaysCrossesMonthsAndLeapDays() {
    assertEquals(CalendarDate(2028, 2, 29), CalendarDate(2028, 2, 28).addingDays(1))
    assertEquals(CalendarDate(2027, 1, 1), CalendarDate(2026, 12, 31).addingDays(1))
    assertEquals(CalendarDate(2026, 2, 28), CalendarDate(2026, 3, 1).addingDays(-1))
  }

  /** Agrees with java.time, before 1970 as well as after it, where the count of days is negative. */
  @Test
  fun weekdayMatchesJavaTime() {
    var days = -40_000
    while (days <= 40_000) {
      assertEquals(
        LocalDate.ofEpochDay(days.toLong()).dayOfWeek.value,
        CalendarDate.fromCivilDays(days).weekday,
        "$days",
      )
      days += 37
    }
  }

  /**
   * Weeks begin on the first weekday asked for, the week a first weekday
   * begins is its own, and the week can begin in the year before.
   */
  @Test
  fun startOfWeek() {
    val monday = CalendarDate(2026, 10, 12)
    val sunday = CalendarDate(2026, 10, 11)
    assertEquals(1, monday.weekday)
    assertEquals(7, sunday.weekday)
    for (offset in 0 until 7) {
      assertEquals(monday, monday.addingDays(offset).startOfWeek(1))
      assertEquals(sunday, sunday.addingDays(offset).startOfWeek(7))
    }
    assertEquals(monday.addingDays(-7), sunday.startOfWeek(1))
    // Friday 2027-01-01 is in the week that began on Monday 2026-12-28, or on
    // Saturday 2026-12-26 where weeks begin on Saturdays.
    val newYear = CalendarDate(2027, 1, 1)
    assertEquals(CalendarDate(2026, 12, 28), newYear.startOfWeek(1))
    assertEquals(CalendarDate(2026, 12, 26), newYear.startOfWeek(6))
    assertEquals(newYear, newYear.startOfWeek(5))
  }

  @Test
  fun daysSince() {
    val date = CalendarDate(2026, 10, 12)
    assertEquals(0, date.daysSince(date))
    assertEquals(400, date.addingDays(400).daysSince(date))
    assertEquals(-9, date.addingDays(-9).daysSince(date))
  }

  @Test
  fun solarDateUsesThePlacesOwnLongitude() {
    // 2026-10-09T20:00Z is the 10th in Tokyo's solar time, the 9th in DC's.
    val instant = Instant.ofEpochSecond(1_791_576_000)
    assertEquals(CalendarDate(2026, 10, 10), CalendarDate.solar(instant, 139.65))
    assertEquals(CalendarDate(2026, 10, 9), CalendarDate.solar(instant, -77.04))
  }
}

class DayTests {
  @Test
  fun fallsBackToMidnightWithoutACycle() {
    val date = CalendarDate(2026, 12, 21)
    val day = assertIs<Day.Midnight>(Day.on(date, tromso, oslo))
    assertEquals(date, day.date)
    assertEquals(Duration.ofDays(1), day.interval.duration)
    assertEquals(0, day.interval.start.atZone(oslo).hour)
    assertEquals(date, Day.dateContaining(day.interval.start.plusSeconds(3600), tromso, oslo))
  }

  @Test
  fun isASunCycleWhereTheSunCrosses() {
    val date = CalendarDate(2026, 10, 9)
    val day = assertIs<Day.Sun>(Day.on(date, lyon, ZoneOffset.UTC))
    assertEquals(date, day.cycle.date)
  }
}

class DayTimelineSpanTests {
  private val october9 = CalendarDate(2026, 10, 9)
  private val january1 = CalendarDate(2026, 1, 1)
  private val places = listOf(lyon to paris, sydney to sydneyZone, tromso to oslo)

  private fun timeline(date: CalendarDate, place: HorizonCoordinates, zone: ZoneId): TimeSpan =
    Day.on(date, place, zone).timeline(Day.on(date.addingDays(1), place, zone), place)

  @Test
  fun runsFromTheMiddleOfOneNightToTheMiddleOfTheNext() {
    val before = cycle(october9.addingDays(-1))
    val cycle = cycle(october9)
    val span = timeline(october9, lyon, paris)
    assertEquals(before.sunset.midpoint(cycle.sunrise), span.start)
    assertEquals(cycle.sunset.midpoint(cycle.nextSunrise), span.end)
  }

  /**
   * One cycle's next sunrise is exactly the next cycle's sunrise, so the marks
   * of the night before, which count down to the former, line up with a span
   * measured from the latter.
   */
  @Test
  fun cyclesChainExactly() {
    for (place in listOf(lyon, sydney)) {
      for (offset in 0 until 366) {
        val date = january1.addingDays(offset)
        assertEquals(cycle(date.addingDays(1), place).sunrise, cycle(date, place).nextSunrise, "$date")
      }
    }
  }

  /** The day opens where a reading turns from the last sunset to this sunrise. */
  @Test
  fun theTopIsWhereReadingsTurnToTilrise() {
    val cycle = cycle(october9)
    val top = Day.on(october9, lyon, paris).top(lyon)
    assertEquals(HorizonLabel.PASTSET, HorizonTime.at(top.minusSeconds(60), lyon)?.label)
    val opening = assertNotNull(HorizonTime.at(top.plusSeconds(60), lyon))
    assertEquals(HorizonLabel.TILRISE, opening.label)
    assertEquals(cycle.sunrise, opening.crossing)
  }

  /** The first sunrise after polar night has no night before to halve. */
  @Test
  fun withoutANightBeforeTheTopIsSolarMidnight() {
    val january15 = CalendarDate(2026, 1, 15)
    assertNull(SunCycle.on(january15.addingDays(-1), tromso))
    assertEquals(january15.solarMidnight(tromso.longitude), Day.on(january15, tromso, oslo).top(tromso))
  }

  @Test
  fun aMidnightPageOpensAtMidnight() {
    val day = Day.on(CalendarDate(2026, 12, 21), tromso, oslo)
    assertEquals(day.interval.start, day.top(tromso))
  }

  /**
   * Consecutive pages meet exactly, so no instant is on two pages or none, and
   * a sun day between sun days is a day long, give or take the minutes the
   * middle of the night moves by. Where the sun stops crossing they may not
   * meet, but every page still shows something.
   */
  @Test
  fun pagesMeetThroughTheYear() {
    for ((place, zone) in places) {
      var previous: Pair<Day, TimeSpan>? = null
      for (offset in 0 until 366) {
        val date = january1.addingDays(offset)
        val day = Day.on(date, place, zone)
        val span = timeline(date, place, zone)
        assertTrue(span.duration > Duration.ZERO, "$date")
        val before = previous
        if (before != null && before.first is Day.Sun && day is Day.Sun) {
          assertEquals(span.start, before.second.end, "$date")
          assertTrue(abs(before.second.duration.secondsDouble - 86_400) <= 10 * 60, "$date")
        }
        previous = day to span
      }
    }
  }

  /**
   * Where the sun goes far enough down for night, nothing a page shows, not
   * even the edge of the frame below its own day, reaches the next morning's
   * twilight.
   */
  @Test
  fun noPageShowsTheNextMorningsTwilight() {
    for ((place, zone) in listOf(lyon to paris, sydney to sydneyZone)) {
      val frame = DayFrame.around(january1.addingDays(182), place, zone, DayAlignment.UTC)
      for (offset in 0 until 366) {
        val date = january1.addingDays(offset)
        val span = timeline(date, place, zone)
        val extent = frame.interval(Day.on(date, place, zone), place)
        // The sun is lowest around the middle of the night, so night at both
        // ends means night all the way between.
        assertEquals(Daylight.Phase.NIGHT, Daylight.phase(span.end, place), "$date")
        assertEquals(Daylight.Phase.NIGHT, Daylight.phase(extent.end, place), "$date")
      }
    }
  }

  /**
   * Each page's frame is a day on from the one before's and as long, across
   * the change back from summer time on October 25 too, so a time of day sits
   * at the same height on every page.
   */
  @Test
  fun framesAreADayApart() {
    val frame = DayFrame.around(october9, lyon, paris, DayAlignment.UTC)
    for (offset in 0 until 30) {
      val date = october9.addingDays(offset)
      val today = frame.interval(Day.on(date, lyon, paris), lyon)
      val tomorrow = frame.interval(Day.on(date.addingDays(1), lyon, paris), lyon)
      assertTrue(abs(today.start.secondsUntil(tomorrow.start) - 86_400) <= 0.001, "$date")
      assertEquals(today.duration, tomorrow.duration)
    }
    // Quarter hours of solar time.
    assertEquals(0L, frame.start.seconds % 900)
    assertEquals(0L, frame.duration.seconds % 900)
  }

  /**
   * Aligned by Horizon Time, each page's frame is as far from its own sunrise,
   * so sunrise sits at the same height on every page, while the frames are as
   * long as each other.
   */
  @Test
  fun alignedByHorizonTimeSunriseHoldsStill() {
    val frame = DayFrame.around(october9, lyon, paris, DayAlignment.HORIZON_TIME)
    for (offset in 0 until 30) {
      val date = october9.addingDays(offset)
      val extent = frame.interval(Day.on(date, lyon, paris), lyon)
      assertEquals(frame.start.negated(), Duration.between(extent.start, cycle(date).sunrise), "$date")
      assertEquals(frame.duration, extent.duration)
    }
    assertEquals(0L, frame.start.seconds % 900)
    assertEquals(0L, frame.duration.seconds % 900)
  }

  /**
   * The frame holds every page's timeline through the year, through polar
   * night and midnight sun too. Aligned by UTC, where the sun crosses every day
   * it's little more than a day; aligned by Horizon Time, longer by however
   * far sunrise moves through the year.
   */
  @Test
  fun theFrameHoldsEveryTimelineThroughTheYear() {
    for (alignment in DayAlignment.entries) {
      for ((place, zone) in places) {
        val frame = DayFrame.around(january1.addingDays(182), place, zone, alignment)
        if (place != tromso) {
          val hours = if (alignment == DayAlignment.UTC) 25L else 29L
          assertTrue(frame.duration <= Duration.ofHours(hours), "$alignment")
        }
        for (offset in 0 until 366) {
          val date = january1.addingDays(offset)
          val span = timeline(date, place, zone)
          val extent = frame.interval(Day.on(date, place, zone), place)
          assertFalse(extent.start.isAfter(span.start), "$alignment $date")
          assertFalse(extent.end.isBefore(span.end), "$alignment $date")
        }
      }
    }
  }

  @Test
  fun theCalendarTurnsOverAtTheNextTop() {
    val top = Day.on(october9.addingDays(1), lyon, paris).top(lyon)
    assertEquals(october9, Day.dateOnTimelineAt(top.minusSeconds(60), lyon, paris))
    assertEquals(october9.addingDays(1), Day.dateOnTimelineAt(top, lyon, paris))
  }

  /**
   * The date the calendar shows for an instant is the page whose timeline
   * holds it, at both ends of every page, wherever pages meet.
   */
  @Test
  fun theCalendarAgreesWithTheTimelines() {
    for ((place, zone) in places) {
      for (offset in 0 until 366) {
        val date = january1.addingDays(offset)
        val span = timeline(date, place, zone)
        val previous = timeline(date.addingDays(-1), place, zone)
        if (previous.end != span.start) continue
        assertEquals(date, Day.dateOnTimelineAt(span.start, place, zone), "$date")
        assertEquals(date, Day.dateOnTimelineAt(span.end.minusSeconds(1), place, zone), "$date")
      }
    }
  }
}

class TimelineLayoutTests {
  private fun at(hour: Double): Instant = Instant.ofEpochMilli((hour * 3_600_000).toLong())

  @Test
  fun separateEventsTakeTheFullWidth() {
    val placed =
      TimelineLayout.place(
        listOf(TimelineLayout.Item("a", at(1.0), at(2.0)), TimelineLayout.Item("b", at(2.0), at(3.0))),
        minimumSeconds = 900,
      )
    assertEquals(TimelineLayout.Placement(0, 1), placed["a"])
    assertEquals(TimelineLayout.Placement(0, 1), placed["b"])
  }

  @Test
  fun aChainOfOverlapsSharesColumnsAndReusesFreedOnes() {
    // a overlaps b, b overlaps c, a and c don't: two columns, c reuses a's.
    val placed =
      TimelineLayout.place(
        listOf(
          TimelineLayout.Item("a", at(1.0), at(2.0)),
          TimelineLayout.Item("b", at(1.5), at(3.0)),
          TimelineLayout.Item("c", at(2.0), at(4.0)),
        ),
        minimumSeconds = 900,
      )
    assertEquals(TimelineLayout.Placement(0, 2), placed["a"])
    assertEquals(TimelineLayout.Placement(1, 2), placed["b"])
    assertEquals(TimelineLayout.Placement(0, 2), placed["c"])
  }

  @Test
  fun zeroLengthEventsStillClaimSpace() {
    val placed =
      TimelineLayout.place(
        listOf(TimelineLayout.Item("a", at(1.0), at(1.0)), TimelineLayout.Item("b", at(1.1), at(2.0))),
        minimumSeconds = 900,
      )
    assertEquals(2, placed["a"]?.columns)
    assertEquals(1, placed["b"]?.column)
  }
}

class HiddenCalendarsTests {
  private val work = CalendarKey("A1", "icloud", "Work")

  @Test
  fun hidesByIdentifierOrByAccountAndTitle() {
    var hidden = HiddenCalendars()
    assertFalse(work in hidden)
    hidden = hidden.settingHidden(true, work)
    assertTrue(work in hidden)
    // The same calendar after its row was made again with a new identifier.
    assertTrue(CalendarKey("B2", "icloud", "Work") in hidden)
    assertFalse(CalendarKey("C3", "google", "Work") in hidden)
    hidden = hidden.settingHidden(false, CalendarKey("B2", "icloud", "Work"))
    assertFalse(work in hidden)
  }
}

class DaylightTests {
  private fun at(ms: Long): Instant = Instant.ofEpochMilli(ms)

  /**
   * The golden hour's edges and nautical dawn and dusk as suncalc 2.0.2's
   * `getTimes` gives them, taken from it under Node: null where it gives an
   * Invalid Date.
   */
  @Test
  fun crossingsMatchSuncalc() {
    data class Case(val ms: Double, val place: HorizonCoordinates, val angle: Double, val rise: Double?, val set: Double?)
    val golden = SunCalc.GOLDEN_HOUR_ANGLE
    val nautical = SunCalc.NAUTICAL_ANGLE
    val cases =
      listOf(
        Case(1_791_633_600_000.0, lyon, golden, 1_791_613_834_815.0, 1_791_649_442_062.0),
        Case(1_791_633_600_000.0, tromso, golden, 1_791_615_839_924.0, 1_791_640_612_086.0),
        Case(1_791_633_600_000.0, sydney, golden, 1_791_575_631_575.0, 1_791_617_471_537.0),
        Case(1_781_870_400_000.0, lyon, golden, 1_781_843_793_730.0, 1_781_894_853_378.0),
        Case(1_781_870_400_000.0, tromso, golden, 1_781_830_609_846.0, 1_781_901_273_220.0),
        Case(1_766_318_400_000.0, tromso, golden, null, null),
        Case(1_791_633_600_000.0, lyon, nautical, 1_791_607_568_396.0, 1_791_655_698_017.0),
        Case(1_791_633_600_000.0, tromso, nautical, 1_791_602_645_675.0, 1_791_653_749_316.0),
        Case(1_791_633_600_000.0, sydney, nautical, 1_791_570_343_108.0, 1_791_622_772_107.0),
        Case(1_781_870_400_000.0, lyon, nautical, 1_781_835_641_429.0, 1_781_903_008_610.0),
        Case(1_781_870_400_000.0, tromso, nautical, null, null),
        Case(1_766_318_400_000.0, tromso, nautical, 1_766_299_610_348.0, 1_766_327_871_221.0),
      )
    for (c in cases) {
      val times = SunCalc.crossings(c.ms, c.place.latitude, c.place.longitude, c.angle)
      // Within the fixtures' 2 ms: the JVM's libm may differ from V8's by an ulp.
      assertTrue(close(times.rise, c.rise), "${c.place} at ${c.ms}, ${c.angle}°: rise ${times.rise}")
      assertTrue(close(times.set, c.set), "${c.place} at ${c.ms}, ${c.angle}°: set ${times.set}")
    }
  }

  private fun close(a: Double?, b: Double?): Boolean =
    if (a == null || b == null) a == b else abs(a - b) <= 2

  /** At the crossings the sun's centre is where suncalc took them. */
  @Test
  fun elevationAtTheCrossingsIsTheirAngle() {
    val cycle = cycle(CalendarDate(2026, 10, 10))
    for (crossing in listOf(cycle.sunrise, cycle.sunset)) {
      val elevation = SunCalc.altitude(epochMs(crossing), lyon.latitude, lyon.longitude)
      assertEquals(SunCalc.SUNRISE_ANGLE, elevation, 0.001)
    }
  }

  /**
   * Night, twilight from nautical dawn to sunrise, golden hour until the sun is
   * 6° up, day until it's back down to 6°, golden hour to sunset, twilight to
   * nautical dusk, and night again, meeting exactly at the crossings the
   * timeline marks.
   */
  @Test
  fun zonesRunFromNauticalDawnToNauticalDusk() {
    val cycle = cycle(CalendarDate(2026, 10, 10))
    val dawn = at(1_791_607_568_396)
    val goldenHourEnd = at(1_791_613_834_815)
    val goldenHour = at(1_791_649_442_062)
    val dusk = at(1_791_655_698_017)
    val span = TimeSpan(dawn.minusSeconds(3600), dusk.plusSeconds(3600))
    val zones = Daylight.zones(span, lyon)
    assertEquals(
      listOf(
        Daylight.Phase.NIGHT,
        Daylight.Phase.TWILIGHT,
        Daylight.Phase.GOLDEN_HOUR,
        Daylight.Phase.DAY,
        Daylight.Phase.GOLDEN_HOUR,
        Daylight.Phase.TWILIGHT,
        Daylight.Phase.NIGHT,
      ),
      zones.map { it.phase },
    )
    val ends = zones.dropLast(1).map { it.interval.end }
    val want = listOf(dawn, cycle.sunrise, goldenHourEnd, goldenHour, cycle.sunset, dusk)
    for ((end, expected) in ends.zip(want)) {
      assertTrue(abs(epochMs(end) - epochMs(expected)) <= 2, "$end is not $expected")
    }
    // In Lyon in October, about 40 minutes of golden hour on the daytime side
    // of each crossing and over an hour of twilight on the other.
    for (i in listOf(2, 4)) {
      assertTrue(abs(zones[i].interval.duration.secondsDouble - 40 * 60) <= 5 * 60)
    }
    for (i in listOf(1, 5)) assertTrue(zones[i].interval.duration > Duration.ofHours(1))
    assertTiles(zones, span)
  }

  /**
   * Where the sun never sinks to -12°, the night is all twilight; under polar
   * night, noon is twilight between two nights; under the midnight sun,
   * midnight is golden hour between two days; and where the sun rises but
   * never climbs 6°, the day is all golden hour.
   */
  @Test
  fun zonesAtTheExtremes() {
    val whiteNight = TimeSpan.of(at(1_781_870_400_000), Duration.ofDays(1))
    val midnightSun = Daylight.zones(whiteNight, tromso)
    assertEquals(
      listOf(Daylight.Phase.DAY, Daylight.Phase.GOLDEN_HOUR, Daylight.Phase.DAY),
      midnightSun.map { it.phase },
    )
    assertTiles(midnightSun, whiteNight)

    val polarNight = TimeSpan.of(at(1_766_275_200_000), Duration.ofDays(1))
    val zones = Daylight.zones(polarNight, tromso)
    assertEquals(
      listOf(Daylight.Phase.NIGHT, Daylight.Phase.TWILIGHT, Daylight.Phase.NIGHT),
      zones.map { it.phase },
    )
    assertTiles(zones, polarNight)

    val lowSun = TimeSpan.of(at(1_769_904_000_000), Duration.ofDays(1))
    val winter = Daylight.zones(lowSun, tromso)
    assertEquals(
      listOf(
        Daylight.Phase.NIGHT,
        Daylight.Phase.TWILIGHT,
        Daylight.Phase.GOLDEN_HOUR,
        Daylight.Phase.TWILIGHT,
        Daylight.Phase.NIGHT,
      ),
      winter.map { it.phase },
    )
    // Golden hour runs from the timeline's sunrise to its sunset.
    val lowCycle = cycle(CalendarDate(2026, 2, 1), tromso)
    assertEquals(lowCycle.sunrise, winter[2].interval.start)
    assertEquals(lowCycle.sunset, winter[2].interval.end)
    assertTiles(winter, lowSun)

    // A late-May night in Tromsø, after the midnight sun has begun to set
    // again: no night, just twilight between sunset and sunrise.
    val summer = TimeSpan.of(at(1_779_062_400_000), Duration.ofDays(1))
    assertFalse(Daylight.zones(summer, tromso).any { it.phase == Daylight.Phase.NIGHT })
  }

  @Test
  fun zonesOfAnEmptyIntervalAreNone() {
    val instant = at(1_791_600_000_000)
    assertEquals(emptyList(), Daylight.zones(TimeSpan(instant, instant), lyon))
  }

  /**
   * The zones cover `interval` end to end, each starting where the one before
   * ends and in a different phase from it.
   */
  private fun assertTiles(zones: List<Daylight.Zone>, interval: TimeSpan) {
    assertEquals(epochMs(interval.start), zones.first().interval.start.let(::epochMs))
    assertEquals(epochMs(interval.end), zones.last().interval.end.let(::epochMs))
    for ((a, b) in zones.zipWithNext()) {
      assertEquals(a.interval.end, b.interval.start)
      assertNotEquals(a.phase, b.phase)
    }
  }
}

class SunPhaseTests {
  /**
   * Daytime runs sunrise to sunset and nighttime sunset to the next sunrise,
   * and sunset itself starts the night, as `0:00 pastset` does.
   */
  @Test
  fun phasesSplitTheCycleAtSunset() {
    val cycle = cycle(CalendarDate(2026, 6, 21))
    val day = SunPhase.of(cycle, cycle.midday)
    assertTrue(day.isDaytime)
    assertEquals(cycle.sunrise, day.start)
    assertEquals(cycle.sunset, day.end)
    assertEquals(HorizonCrossing.SUNSET, day.endCrossing)

    val night = SunPhase.of(cycle, cycle.sunset)
    assertFalse(night.isDaytime)
    assertEquals(cycle.sunset, night.start)
    assertEquals(cycle.nextSunrise, night.end)
    assertEquals(HorizonCrossing.SUNSET, night.startCrossing)
    assertEquals(HorizonCrossing.SUNRISE, night.endCrossing)
  }

  /**
   * The wave starts at each crossing, is halfway where the reading turns from
   * counting up to counting down, and never leaves 0–1.
   */
  @Test
  fun progressRunsFromEmptyToFull() {
    val cycle = cycle(CalendarDate(2026, 12, 21))
    val day = SunPhase.of(cycle, cycle.sunrise)
    assertEquals(0.0, day.progress(cycle.sunrise))
    assertEquals(0.5, day.progress(cycle.midday), 1e-9)
    assertEquals(1.0, day.progress(cycle.sunset))
    assertEquals(0.0, day.progress(cycle.sunrise.minusSeconds(60)))
    assertEquals(1.0, day.progress(cycle.sunset.plusSeconds(60)))
  }

  @Test
  fun containingAgreesWithTheReading() {
    for (month in 1..12) {
      val cycle = cycle(CalendarDate(2026, month, 10))
      var instant = cycle.sunrise
      while (instant.isBefore(cycle.nextSunrise)) {
        val phase = assertNotNull(SunPhase.containing(instant, lyon))
        val reading = assertNotNull(HorizonTime.at(instant, lyon))
        // The reading names the phase's own crossing on each side of its
        // middle: the one just passed, then the one to come.
        val expected = if (phase.progress(instant) <= 0.5) phase.startCrossing else phase.endCrossing
        assertEquals(expected, reading.crossingKind, "$instant")
        instant = instant.plusSeconds(37 * 60)
      }
    }
  }

  @Test
  fun noPhaseInPolarNight() {
    // 2026-12-21T12:00Z.
    assertNull(SunPhase.containing(Instant.ofEpochSecond(1_797_854_400), tromso))
  }
}
