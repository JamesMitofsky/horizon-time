package com.ordinaryshapes.horizontimekit

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/**
 * One page of the calendar: a sun cycle where the sun crosses the horizon, and
 * a plain midnight-to-midnight day where it doesn't. Horizon Time has no
 * reading under midnight sun or polar night, and the site's implementation
 * deliberately returns nothing there rather than inventing one, so the app
 * falls back to the clock instead of showing a day that isn't real.
 *
 * Ported from the iOS app's `Day.swift`; read its comments beside these.
 */
sealed class Day {
  data class Sun(val cycle: SunCycle) : Day()

  data class Midnight(val midnightDate: CalendarDate, val span: TimeSpan) : Day()

  val date: CalendarDate
    get() =
      when (this) {
        is Sun -> cycle.date
        is Midnight -> midnightDate
      }

  val interval: TimeSpan
    get() =
      when (this) {
        is Sun -> cycle.interval
        is Midnight -> span
      }

  /**
   * Where this page's timeline begins: the middle of the night before, where
   * Horizon Time stops counting from the last sunset and starts counting down
   * to this sunrise (`tilrise`). So the page opens in the dark, past the
   * evening's twilight and before the morning's, and a 6:30 train before an
   * 8:10 winter sunrise is on the day it's part of, while a 23:00 film stays
   * at the end of the day before.
   *
   * Without a night before to halve (just after polar night or midnight sun),
   * it's the date's mean solar midnight, which the middle of a night stays
   * near. A midnight page begins at midnight.
   */
  fun top(coordinates: HorizonCoordinates): Instant {
    val cycle = (this as? Sun)?.cycle ?: return interval.start
    val previous = SunCycle.on(cycle.date.addingDays(-1), coordinates)
    if (previous == null || !previous.sunset.isBefore(cycle.sunrise)) {
      return cycle.date.solarMidnight(coordinates.longitude)
    }
    return previous.sunset.midpoint(cycle.sunrise)
  }

  /**
   * The span this page's timeline shows: from its `top` down to the next
   * page's, so consecutive pages meet without overlapping and every instant is
   * on exactly one of them. A sun day therefore runs about 24 hours, from the
   * middle of one night to the middle of the next, and never reaches the next
   * morning's twilight.
   *
   * Where the next page's top doesn't come after this one's, which only a
   * switch between sun days and midnight days in a zone far from its solar
   * time could bring about, this page runs to its own end instead.
   */
  fun timeline(next: Day, coordinates: HorizonCoordinates): TimeSpan {
    val top = top(coordinates)
    val bottom = next.top(coordinates)
    return TimeSpan(top, if (bottom.isAfter(top)) bottom else interval.end)
  }

  companion object {
    /** The page for `date` at this place, reading midnight in `zone` when it falls back. */
    fun on(date: CalendarDate, coordinates: HorizonCoordinates, zone: ZoneId): Day {
      SunCycle.on(date, coordinates)?.let { return Sun(it) }
      val local = date.toLocalDate()
      val start = local.atStartOfDay(zone).toInstant()
      val end = local.plusDays(1).atStartOfDay(zone).toInstant()
      return Midnight(date, TimeSpan(start, end))
    }

    /** The date of the page `instant` falls on: its sun cycle's, or else its local date in `zone`. */
    fun dateContaining(instant: Instant, coordinates: HorizonCoordinates, zone: ZoneId): CalendarDate {
      SunCycle.containing(instant, coordinates)?.let { return it.date }
      return CalendarDate.of(instant.atZone(zone).toLocalDate())
    }

    /**
     * The date of the page whose `timeline` shows `instant`: the page of its
     * sun cycle, or the next one once the next one's top has passed, so the
     * calendar turns over in the middle of the night.
     */
    fun dateOnTimelineAt(instant: Instant, coordinates: HorizonCoordinates, zone: ZoneId): CalendarDate {
      val date = dateContaining(instant, coordinates, zone)
      // Off the sun's cycles, a local date can begin before the solar midnight
      // a sun day after it opens at.
      if (instant.isBefore(on(date, coordinates, zone).top(coordinates))) return date.addingDays(-1)
      val next = on(date.addingDays(1), coordinates, zone)
      return if (!instant.isBefore(next.top(coordinates))) next.date else date
    }
  }
}

/**
 * Mean solar midnight at `longitude` as this date begins, the midnight whose
 * noon `SunCycle.on` asks about. Consecutive dates' are exactly a day apart,
 * whatever the zone and its daylight saving.
 */
fun CalendarDate.solarMidnight(longitude: Double): Instant =
  instantOfSeconds(civilDays.toDouble() * 86_400 - longitude / 15 * 3600)

/**
 * What holds still from one page to the next as the days page past: each
 * page's frame is laid at the same offset from its `anchor`.
 */
enum class DayAlignment {
  /**
   * Each page's frame is a day on from the one before's, so an instant and the
   * one a day later sit at the same height, and sunrise and sunset move.
   */
  UTC,

  /**
   * Each page's frame is as far from its own sunrise, so sunrise and the
   * readings counted from it hold still, and the clock and sunset move.
   */
  HORIZON_TIME;

  /**
   * What `day`'s frame is laid out from.
   *
   * Aligned by Horizon Time, a midnight page has no sunrise, so it takes six
   * in the morning of solar time, where the sun rises at the equinoxes:
   * halfway between the solar midnight and noon that the sunrises either side
   * of polar night and midnight sun close in on.
   */
  fun anchor(day: Day, coordinates: HorizonCoordinates): Instant {
    val midnight = day.date.solarMidnight(coordinates.longitude)
    return when (this) {
      UTC -> midnight
      HORIZON_TIME ->
        when (day) {
          is Day.Sun -> day.cycle.sunrise
          is Day.Midnight -> midnight.plusSeconds(6 * 3600)
        }
    }
  }
}

/**
 * The stretch of time every page lays its timeline over: the same offset from
 * each page's anchor (`DayAlignment.anchor`) and the same length. So whatever
 * the alignment holds still sits at the same height on every page, and the
 * pages share one height.
 *
 * Within the frame, a page's `timeline` is its own, and the time either side
 * belongs to the pages before and after.
 */
data class DayFrame(
  val alignment: DayAlignment,
  /** From a page's anchor to the top of its frame: negative where the frame begins before it. */
  val start: Duration,
  val duration: Duration,
) {
  /** The frame of `day`'s page. */
  fun interval(day: Day, coordinates: HorizonCoordinates): TimeSpan =
    TimeSpan.of(alignment.anchor(day, coordinates).plus(start), duration)

  companion object {
    /** How far out the frame's ends are rounded, in seconds. */
    internal const val STEP = 15 * 60.0

    /**
     * The least frame, to quarter hours from the anchor, that holds every
     * page's `timeline` through the year around `date`.
     *
     * Aligned by UTC, a sun day's top is the middle of a night, which keeps
     * within half an hour or so of solar midnight all year, so the frame is
     * little more than a day. A midnight page goes by the clock instead, and a
     * frame holding those too is longer by however far the zone is from solar
     * time. Aligned by Horizon Time, the frame is longer by however far
     * sunrise moves through the year.
     *
     * A year of pages covers every season. Further away the sun keeps the same
     * times to within a minute, which rounding out to the quarter hour leaves
     * room for.
     */
    fun around(
      date: CalendarDate,
      coordinates: HorizonCoordinates,
      zone: ZoneId,
      alignment: DayAlignment,
    ): DayFrame {
      var low = Double.POSITIVE_INFINITY
      var high = Double.NEGATIVE_INFINITY
      // Each page's next is the following page, so each day is worked out once.
      var day = Day.on(date.addingDays(-183), coordinates, zone)
      for (offset in -183..183) {
        val next = Day.on(date.addingDays(offset + 1), coordinates, zone)
        val timeline = day.timeline(next, coordinates)
        val anchor = alignment.anchor(day, coordinates)
        low = min(low, anchor.secondsUntil(timeline.start))
        high = max(high, anchor.secondsUntil(timeline.end))
        day = next
      }
      val start = floor(low / STEP) * STEP
      val end = ceil(high / STEP) * STEP
      return DayFrame(alignment, Duration.ofSeconds(start.toLong()), Duration.ofSeconds((end - start).toLong()))
    }
  }
}
