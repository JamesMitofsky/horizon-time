package com.ordinaryshapes.horizontimekit

import java.time.Duration
import java.time.Instant

/**
 * One count of Horizon Time as Android's `Chronometer` can run it by itself:
 * the launcher ticks it, so it's right whether or not the app ever wakes.
 *
 * A `Chronometer` writes `4:30:12`, and `30:12` under an hour, into a
 * `java.util.Formatter` format, whose precision can cut it short: `%.4s`
 * leaves `4:30`. What it can't do is choose a cut by the time it shows, so a
 * cut is only used while it's sure to fall after the minutes. Near where the
 * hours gain or lose a figure, and all through the hour nearest the crossing,
 * the count is written whole, seconds too, which reads true on both sides.
 */
data class LiveCount(
  val time: HorizonTime,
  /** What to hand `Chronometer.setFormat`. */
  val format: String,
  /** The widest text it shows while it holds, in zeros, to fit a size to. */
  val widest: String,
  /** When its format may stop reading right. */
  val holdsUntil: Instant,
) {
  internal companion object {
    private val HOUR: Duration = Duration.ofHours(1)
    private val TEN_HOURS: Duration = Duration.ofHours(10)
    private const val WHOLE = "%s"
    private const val ONE_FIGURE = "%.4s"
    private const val TWO_FIGURES = "%.5s"

    /**
     * `time` at `now`, changing format `margin` before it must, which is how
     * late the redraw that changes it can be without the text going wrong.
     */
    fun of(time: HorizonTime, now: Instant, margin: Duration): LiveCount {
      fun count(format: String, widest: String, until: Instant) = LiveCount(time, format, widest, until)
      val crossing = time.crossing
      return when (time.direction) {
        HorizonDirection.ELAPSED -> {
          val elapsed = Duration.between(crossing, now)
          when {
            elapsed < HOUR -> count(WHOLE, "00:00", crossing + HOUR)
            elapsed < TEN_HOURS - margin -> count(ONE_FIGURE, "0:00", crossing + TEN_HOURS - margin)
            elapsed < TEN_HOURS -> count(WHOLE, "0:00:00", crossing + TEN_HOURS)
            else -> count(TWO_FIGURES, "00:00", Instant.MAX)
          }
        }
        HorizonDirection.COUNTDOWN -> {
          val left = Duration.between(now, crossing)
          when {
            left > TEN_HOURS + margin -> count(TWO_FIGURES, "00:00", crossing - TEN_HOURS - margin)
            left >= TEN_HOURS -> count(WHOLE, "00:00:00", crossing - TEN_HOURS + TICK)
            left > HOUR + margin -> count(ONE_FIGURE, "0:00", crossing - HOUR - margin)
            left >= HOUR -> count(WHOLE, "0:00:00", crossing - HOUR + TICK)
            // Past its crossing a Chronometer counts on below zero, `−00:05`,
            // until the widget is redrawn for the next phase.
            else -> count(WHOLE, "−00:00", crossing)
          }
        }
      }
    }

    /** A count down leaves an hour the millisecond after it reaches it. */
    private val TICK: Duration = Duration.ofMillis(1)
  }
}

/**
 * Horizon Time and its flipside as two running counts, and when they next
 * have to be set afresh: a few times a day, rather than at each minute of
 * either. In between, and for as long as a redraw is late, both stay true.
 */
data class LiveReading(val reading: LiveCount, val flipside: LiveCount, val changesAt: Instant) {
  companion object {
    /** Null wherever `HorizonTime.at` is. */
    fun at(now: Instant, place: HorizonCoordinates, margin: Duration): LiveReading? {
      val reading = HorizonTime.at(now, place) ?: return null
      val flipside = HorizonTime.flipside(now, place) ?: return null
      val live = LiveCount.of(reading, now, margin)
      val other = LiveCount.of(flipside, now, margin)
      // The two trade places at the phase's midpoint, just past it since a tie
      // stays with the crossing behind, and both start over at its end.
      val handover =
        if (reading.direction == HorizonDirection.ELAPSED) {
          val half = Math.floorDiv(reading.crossing.toEpochMilli() + flipside.crossing.toEpochMilli(), 2L)
          Instant.ofEpochMilli(half + 1)
        } else {
          reading.crossing
        }
      return LiveReading(live, other, minOf(handover, live.holdsUntil, other.holdsUntil))
    }
  }
}
