package com.ordinaryshapes.horizontimekit

import java.time.Instant
import java.time.LocalDate
import java.util.Locale
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.truncate

// Horizon Time (LHST), ported from packages/horizon-time/src/horizon-time.ts,
// which is the specification: read it for the reasoning behind each rule. This
// file keeps its structure and names, and the iOS port's (HorizonTime.swift),
// so the three can be compared side by side, and fixtures/horizon-time.json
// holds the TypeScript's own answers for the tests to check this against.
//
// A sun cycle runs sunrise to sunrise, split by sunset into daytime and
// nighttime. A reading counts up from the crossing just passed until the next
// one is closer, then counts down to that one:
// pastrise → tilset → pastset → tilrise.
//
// Like SunCalc, the arithmetic is done in whole Unix milliseconds, which is
// how JavaScript holds every Date. Instants only appear at the API's edges.

data class HorizonCoordinates(val latitude: Double, val longitude: Double)

enum class HorizonCrossing(val rawValue: String) {
  SUNRISE("sunrise"),
  SUNSET("sunset"),
}

enum class HorizonDirection {
  ELAPSED,
  COUNTDOWN,
}

/** Every label, in the order a sun cycle reads them. */
enum class HorizonLabel(val rawValue: String) {
  PASTRISE("pastrise"),
  TILSET("tilset"),
  PASTSET("pastset"),
  TILRISE("tilrise");

  companion object {
    fun of(direction: HorizonDirection, crossing: HorizonCrossing): HorizonLabel =
      when (direction) {
        HorizonDirection.ELAPSED -> if (crossing == HorizonCrossing.SUNRISE) PASTRISE else PASTSET
        HorizonDirection.COUNTDOWN -> if (crossing == HorizonCrossing.SUNRISE) TILRISE else TILSET
      }
  }
}

/** One reading of Horizon Time. */
data class HorizonTime(
  val label: HorizonLabel,
  val direction: HorizonDirection,
  /** The crossing the label names: the nearer of the two either side. */
  val crossing: Instant,
  val crossingKind: HorizonCrossing,
  /** Whole seconds between the instant and that crossing. Never negative. */
  val seconds: Int,
  /** Unsigned clock form, e.g. `4:30`. The label says which way it runs. */
  val display: String,
  /**
   * When `display` next changes: the coming minute tick, or the switch to the
   * other half of the phase, whichever comes first.
   */
  val changesAt: Instant,
) {
  /** The display and the label together, e.g. `4:30 pastrise`. */
  val text: String
    get() = "$display ${label.rawValue}"

  companion object {
    /**
     * Horizon Time at a place, or null where the sun doesn't cross the horizon
     * often enough to bracket the instant.
     */
    fun at(moment: Instant, coordinates: HorizonCoordinates): HorizonTime? {
      val now = epochMs(moment)
      val ends = bracket(now, coordinates) ?: return null
      // Ties hold on the elapsed half, so a crossing reads as 0:00 past it.
      val isElapsed = now - ends.previous.at <= ends.next.at - now
      return reading(now, ends, isElapsed)
    }

    /**
     * The other half of the standard's pair, `horizonFlipside` in the
     * TypeScript: the same instant counted the other way, to or from the
     * farther crossing. Beside `5:18 pastset` it reads `7:11 tilrise`, and the
     * two together are the phase's length. Null wherever `at` is.
     *
     * It changes hands when the reading does: at the phase's midpoint the
     * reading turns from counting up to counting down and this the other way,
     * and at the next crossing both start over on the next phase.
     */
    fun flipside(moment: Instant, coordinates: HorizonCoordinates): HorizonTime? {
      val now = epochMs(moment)
      val ends = bracket(now, coordinates) ?: return null
      // The reading's own half, chosen as `at` chooses it; this takes the other.
      val readingIsElapsed = now - ends.previous.at <= ends.next.at - now
      return reading(now, ends, !readingIsElapsed)
    }

    /**
     * The crossings either side of `now`: the last at or before it and the
     * first after, or null where the sun doesn't make both.
     */
    private fun bracket(now: Double, coordinates: HorizonCoordinates): Bracket? {
      val crossings = crossingsAround(now, coordinates)
      val previous = crossings.lastOrNull { it.at <= now } ?: return null
      val next = crossings.firstOrNull { it.at > now } ?: return null
      return Bracket(previous, next)
    }

    /** A count from the previous crossing or down to the next, in the TypeScript's order of operations. */
    private fun reading(now: Double, ends: Bracket, isElapsed: Boolean): HorizonTime {
      val previous = ends.previous
      val next = ends.next
      val sincePrevious = now - previous.at
      val untilNext = next.at - now

      val direction = if (isElapsed) HorizonDirection.ELAPSED else HorizonDirection.COUNTDOWN
      val chosen = if (isElapsed) previous else next
      val distanceMs = if (isElapsed) sincePrevious else untilNext
      val seconds = max(0, floor(distanceMs / 1000).toInt())

      // An elapsed count changes on the minute measured from its crossing, a
      // countdown on the minute measured to it. Seconds are floored, so a
      // count up changes as it reaches the next whole minute, and a count down
      // the millisecond after it leaves one.
      val minuteRemainder = distanceMs % MINUTE_MS
      val untilMinuteTick = if (isElapsed) MINUTE_MS - minuteRemainder else minuteRemainder + 1

      // The display also changes hands at the first whole millisecond past the
      // phase midpoint, where the next crossing becomes the closer one (a tie
      // at the midpoint itself still reads as elapsed), and at that crossing.
      // Which comes next depends on the half of the phase, not on which way
      // this count runs: the flipside is in the same half, counting the other
      // way.
      val untilSwitch =
        if (sincePrevious <= untilNext) floor((previous.at + next.at) / 2) + 1 - now else untilNext

      val totalMinutes = seconds / 60
      val hours = totalMinutes / 60
      val minutes = totalMinutes % 60

      return HorizonTime(
        label = HorizonLabel.of(direction, chosen.kind),
        direction = direction,
        crossing = instant(chosen.at),
        crossingKind = chosen.kind,
        seconds = seconds,
        display = "$hours:${if (minutes < 10) "0" else ""}$minutes",
        changesAt = instant(now + max(1.0, min(untilMinuteTick, untilSwitch))),
      )
    }
  }
}

/** A calendar date with no time or zone. */
data class CalendarDate(
  val year: Int,
  /** 1–12. */
  val month: Int,
  val day: Int,
) : Comparable<CalendarDate> {
  /** The date `days` after this one (before, for a negative count). */
  fun addingDays(days: Int): CalendarDate = fromCivilDays(civilDays + days)

  /** This date as java.time holds it, e.g. to find where it begins in a zone. */
  fun toLocalDate(): LocalDate = LocalDate.of(year, month, day)

  override fun compareTo(other: CalendarDate): Int = civilDays.compareTo(other.civilDays)

  /** E.g. `2026-10-09`, in ASCII digits whatever the device's locale. */
  override fun toString(): String = String.format(Locale.ROOT, "%04d-%02d-%02d", year, month, day)

  /**
   * Days since 1970-01-01 in the proleptic Gregorian calendar (Howard
   * Hinnant's `days_from_civil`), the arithmetic JavaScript's `Date.UTC` does,
   * without needing a calendar.
   */
  val civilDays: Int
    get() {
      val y = if (month <= 2) year - 1 else year
      val era = (if (y >= 0) y else y - 399) / 400
      val yoe = y - era * 400
      val mp = (month + 9) % 12
      val doy = (153 * mp + 2) / 5 + day - 1
      val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
      return era * 146_097 + doe - 719_468
    }

  companion object {
    fun fromCivilDays(days: Int): CalendarDate {
      val z = days + 719_468
      val era = (if (z >= 0) z else z - 146_096) / 146_097
      val doe = z - era * 146_097
      val yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365
      val doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
      val mp = (5 * doy + 2) / 153
      val day = doy - (153 * mp + 2) / 5 + 1
      val month = if (mp < 10) mp + 3 else mp - 9
      return CalendarDate(yoe + era * 400 + (if (month <= 2) 1 else 0), month, day)
    }

    fun of(date: LocalDate): CalendarDate = CalendarDate(date.year, date.monthValue, date.dayOfMonth)

    /**
     * The calendar date, at this longitude's mean solar time, that `instant`
     * falls on: how a cycle's date is named at the place itself, whatever zone
     * the device is in.
     */
    fun solar(instant: Instant, longitude: Double): CalendarDate {
      val shifted = truncate(epochMs(instant) + solarOffsetMs(longitude))
      return fromCivilDays(floor(shifted / SunCalc.DAY_MS).toInt())
    }
  }
}

/**
 * One sunrise-to-sunrise cycle: daytime runs `sunrise` → `sunset`, nighttime
 * `sunset` → `nextSunrise`.
 */
data class SunCycle(
  val date: CalendarDate,
  val sunrise: Instant,
  val sunset: Instant,
  val nextSunrise: Instant,
) {
  val interval: TimeSpan
    get() = TimeSpan(sunrise, nextSunrise)

  /**
   * Halfway from sunrise to sunset, where the reading stops counting up from
   * sunrise (`pastrise`) and starts counting down to sunset (`tilset`). The
   * night's halfway point is where the calendar's day turns over (`Day.top`).
   */
  val midday: Instant
    get() = sunrise.midpoint(sunset)

  /**
   * Whole-hour marks through the cycle, each labelled as `HorizonTime.at`
   * would read it: counting up from a phase's opening crossing through its
   * first half, down to its closing crossing through the second. So marks are
   * an hour apart except across each phase's midpoint, where the count
   * switches crossings. The crossings themselves are not marks.
   */
  val hourMarks: List<HorizonMark>
    get() =
      marks(sunrise, sunset, HorizonCrossing.SUNRISE, HorizonCrossing.SUNSET) +
        marks(sunset, nextSunrise, HorizonCrossing.SUNSET, HorizonCrossing.SUNRISE)

  private fun marks(
    start: Instant,
    end: Instant,
    crossing: HorizonCrossing,
    next: HorizonCrossing,
  ): List<HorizonMark> {
    val half = start.secondsUntil(end) / 2
    val result = ArrayList<HorizonMark>()
    // Up to and including the midpoint, where a tie reads as elapsed.
    var hours = 1
    while (hours * 3600.0 <= half) {
      result.add(
        HorizonMark(
          start.plusSeconds(hours * 3600L),
          HorizonLabel.of(HorizonDirection.ELAPSED, crossing),
          hours,
        )
      )
      hours += 1
    }
    val countdown = ArrayList<HorizonMark>()
    hours = 1
    while (hours * 3600.0 < half) {
      countdown.add(
        HorizonMark(
          end.minusSeconds(hours * 3600L),
          HorizonLabel.of(HorizonDirection.COUNTDOWN, next),
          hours,
        )
      )
      hours += 1
    }
    for (index in countdown.indices.reversed()) result.add(countdown[index])
    return result
  }

  companion object {
    /**
     * The cycle that starts with the sunrise on `date` at this place, or null
     * where the sun skips one of its three crossings.
     *
     * suncalc is handed that date's mean solar noon at this longitude: the one
     * instant unambiguously inside the date wherever the place is.
     */
    fun on(date: CalendarDate, coordinates: HorizonCoordinates): SunCycle? {
      val noon =
        date.civilDays.toDouble() * SunCalc.DAY_MS + 12 * HOUR_MS - solarOffsetMs(coordinates.longitude)
      // Each truncated to a whole millisecond, as `new Date(noon)` is there.
      val today = SunCalc.sunriseSunset(truncate(noon), coordinates.latitude, coordinates.longitude)
      val tomorrow =
        SunCalc.sunriseSunset(truncate(noon + SunCalc.DAY_MS), coordinates.latitude, coordinates.longitude)
      val sunrise = today.rise ?: return null
      val sunset = today.set ?: return null
      val nextSunrise = tomorrow.rise ?: return null
      return SunCycle(date, instant(sunrise), instant(sunset), instant(nextSunrise))
    }

    /**
     * The cycle `instant` falls in, or null where the sun doesn't cross the
     * horizon around it.
     */
    fun containing(instant: Instant, coordinates: HorizonCoordinates): SunCycle? {
      val solarDate = CalendarDate.solar(instant, coordinates.longitude)
      // Before the day's sunrise, the instant is in the previous date's night.
      for (offset in intArrayOf(0, -1, 1)) {
        val cycle = on(solarDate.addingDays(offset), coordinates) ?: continue
        if (!cycle.sunrise.isAfter(instant) && instant.isBefore(cycle.nextSunrise)) return cycle
      }
      return null
    }
  }
}

/** A whole number of hours since or until a crossing, for a timeline's gutter. */
data class HorizonMark(val instant: Instant, val label: HorizonLabel, val hours: Int) {
  /** E.g. `3:00`. */
  val display: String
    get() = "$hours:00"
}

// Shared arithmetic

/** A crossing in whole Unix milliseconds, as the arithmetic holds it. */
private data class Crossing(val at: Double, val kind: HorizonCrossing)

private data class Bracket(val previous: Crossing, val next: Crossing)

/**
 * Every crossing in the three days around `now`, in order. Three because the
 * pair bracketing a moment can straddle a calendar boundary either way.
 */
private fun crossingsAround(now: Double, coordinates: HorizonCoordinates): List<Crossing> {
  val found = ArrayList<Crossing>(6)
  for (offsetDays in doubleArrayOf(-1.0, 0.0, 1.0)) {
    val times =
      SunCalc.sunriseSunset(now + offsetDays * SunCalc.DAY_MS, coordinates.latitude, coordinates.longitude)
    times.rise?.let { found.add(Crossing(it, HorizonCrossing.SUNRISE)) }
    times.set?.let { found.add(Crossing(it, HorizonCrossing.SUNSET)) }
  }
  // Stable, as Swift's sort is in practice for these few: crossings never tie.
  found.sortBy { it.at }
  return found
}
