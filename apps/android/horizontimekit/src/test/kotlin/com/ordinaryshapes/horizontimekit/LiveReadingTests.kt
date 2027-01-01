package com.ordinaryshapes.horizontimekit

import java.time.Duration
import java.time.Instant
import java.util.Locale
import kotlin.math.abs
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** What the widget's text says, run as the launcher runs it, however late the app is to set it again. */
class LiveReadingTests {
  private val places =
    listOf(
      HorizonCoordinates(45.76, 4.84),
      HorizonCoordinates(-33.8688, 151.2093),
      HorizonCoordinates(1.3521, 103.8198),
      // Nights of four hours and of twenty.
      HorizonCoordinates(64.1466, -21.9426),
    )

  /** A year of each place, sampled every few seconds to minutes, with every redraw as late as it's allowed to be. */
  @Test
  fun textIsRightUntilRedrawnHoweverLate() {
    val random = Random(7)
    for (margin in listOf(Duration.ofMinutes(1), Duration.ofMinutes(15))) {
      for (place in places) {
        var drawn = Instant.parse("2026-01-01T00:00:00Z")
        val end = Instant.parse("2027-01-01T00:00:00Z")
        var redraws = 0
        while (drawn < end) {
          val live = assertNotNull(LiveReading.at(drawn, place, margin))
          assertTrue(live.changesAt > drawn, "never moves on from $drawn")
          val redrawn = live.changesAt + Duration.ofMillis(random.nextLong(margin.toMillis() + 1))
          var now = drawn
          while (now < redrawn) {
            check(live.reading, now)
            check(live.flipside, now)
            if (now < live.changesAt) {
              // On time, it's also the reading Horizon Time gives.
              val reading = assertNotNull(HorizonTime.at(now, place))
              assertEquals(reading.label, live.reading.time.label, "$now")
              assertEquals(reading.crossing, live.reading.time.crossing, "$now")
            }
            now += Duration.ofMillis(random.nextLong(1, 400_000))
          }
          // And at the last moment before it's drawn again.
          check(live.reading, redrawn.minusMillis(1))
          check(live.flipside, redrawn.minusMillis(1))
          drawn = redrawn
          redraws++
        }
        // Where a reading's own minutes would take some 2,800 a day.
        assertTrue(redraws / 365 < 24, "$redraws redraws in a year at $place")
      }
    }
  }

  /** At an hour or more, the text is exactly the display the app shows. */
  @Test
  fun readsAsTheAppDoes() {
    val now = Instant.parse("2026-06-21T07:00:00Z")
    val live = assertNotNull(LiveReading.at(now, places[0], Duration.ofMinutes(1)))
    assertEquals(live.reading.time.display, text(live.reading, now))
    assertEquals(live.flipside.time.display, text(live.flipside, now))
  }

  /** The text says how far `now` is from its crossing, and never stops short of the minutes. */
  private fun check(count: LiveCount, now: Instant) {
    val shown = text(count, now)
    val time = count.time
    val signed =
      if (time.direction == HorizonDirection.ELAPSED) Duration.between(time.crossing, now)
      else Duration.between(now, time.crossing)
    val seconds = wholeSeconds(signed)
    val at = "$shown from ${count.format}, $now, ${time.label} ${time.crossing}"
    val parts = shown.removePrefix("−").split(":")
    assertTrue(parts.all { it.length == 2 || (it === parts.first() && it.length == 1) }, at)
    val read =
      when {
        // Whole: `1:12:45`, or `42:17` under an hour.
        count.format == "%s" -> parts.fold(0L) { sum, part -> sum * 60 + part.toLong() }
        else -> {
          assertEquals(2, parts.size, at)
          assertTrue(abs(seconds) >= 3600, "minutes read as hours: $at")
          (parts[0].toLong() * 60 + parts[1].toLong()) * 60
        }
      }
    val expected = if (count.format == "%s") abs(seconds) else abs(seconds) / 60 * 60
    assertEquals(expected, read, at)
    assertEquals(seconds < 0, shown.startsWith("−"), at)
  }

  /** `Chronometer.updateText`: seconds, through `DateUtils.formatElapsedTime`, through the format. */
  private fun text(count: LiveCount, now: Instant): String {
    val crossing = count.time.crossing
    val seconds =
      wholeSeconds(
        if (count.time.direction == HorizonDirection.ELAPSED) Duration.between(crossing, now)
        else Duration.between(now, crossing)
      )
    val s = abs(seconds)
    val clock =
      if (s >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
      else String.format(Locale.ROOT, "%02d:%02d", s / 60, s % 60)
    return String.format(Locale.ROOT, count.format, if (seconds < 0) "−$clock" else clock)
  }

  private fun wholeSeconds(duration: Duration): Long = Math.floorDiv(duration.toMillis(), 1000L)
}
