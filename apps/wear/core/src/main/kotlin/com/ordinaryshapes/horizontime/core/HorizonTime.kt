package com.ordinaryshapes.horizontime.core

// Horizon Time (LHST), ported from packages/horizon-time/src/horizon-time.ts,
// which is the specification: read it for the reasoning behind each rule. This
// file keeps its structure and names, and the Swift port's
// (apps/ios/HorizonTimeKit), so the three can be compared side by side, and
// fixtures/horizon-time.json holds the TypeScript's own answers for the tests
// to check this against.
//
// A sun cycle runs sunrise to sunrise, split by sunset into daytime and
// nighttime. A reading counts up from the crossing just passed until the next
// one is closer, then counts down to that one:
// pastrise → tilset → pastset → tilrise.
//
// Like SunCalc, the arithmetic is done in Unix milliseconds held as Doubles,
// which is how JavaScript holds every Date. Instants at the API's edges are
// whole Unix milliseconds in Longs.

data class HorizonCoordinates(val latitude: Double, val longitude: Double)

enum class HorizonCrossing {
  SUNRISE,
  SUNSET,
}

enum class HorizonDirection {
  ELAPSED,
  COUNTDOWN,
}

/** Every label, in the order a sun cycle reads them. */
enum class HorizonLabel(val text: String) {
  PASTRISE("pastrise"),
  TILSET("tilset"),
  PASTSET("pastset"),
  TILRISE("tilrise");

  companion object {
    fun of(direction: HorizonDirection, crossing: HorizonCrossing): HorizonLabel =
      when (direction) {
        HorizonDirection.ELAPSED ->
          if (crossing == HorizonCrossing.SUNRISE) PASTRISE else PASTSET
        HorizonDirection.COUNTDOWN ->
          if (crossing == HorizonCrossing.SUNRISE) TILRISE else TILSET
      }
  }
}

/** One reading of Horizon Time. */
data class HorizonTime(
  val label: HorizonLabel,
  val direction: HorizonDirection,
  /** The crossing the label names, in Unix milliseconds. */
  val crossing: Long,
  val crossingKind: HorizonCrossing,
  /** Whole seconds between the instant and that crossing. Never negative. */
  val seconds: Long,
  /** Unsigned clock form, e.g. `4:30`. The label says which way it runs. */
  val display: String,
  /**
   * When `display` next changes, in Unix milliseconds: the coming minute
   * tick, or the switch to the other half of the phase, whichever comes
   * first.
   */
  val changesAt: Long,
) {
  /** The display and the label together, e.g. `4:30 pastrise`. */
  val text: String
    get() = "$display ${label.text}"

  companion object {
    /**
     * Horizon Time at a place, or null where the sun doesn't cross the
     * horizon often enough to bracket the instant.
     */
    fun at(moment: Long, coordinates: HorizonCoordinates): HorizonTime? {
      val now = moment.toDouble()
      val ends = bracket(now, coordinates) ?: return null
      return count(now, ends, isNearerPrevious(now, ends))
    }

    /**
     * The other half of the standard's pair, `horizonFlipside` in the
     * TypeScript: the same instant counted the other way, to or from the
     * farther crossing. Beside `5:18 pastset` it reads `7:11 tilrise`. Null
     * wherever [at] is.
     */
    fun flipside(moment: Long, coordinates: HorizonCoordinates): HorizonTime? {
      val now = moment.toDouble()
      val ends = bracket(now, coordinates) ?: return null
      return count(now, ends, !isNearerPrevious(now, ends))
    }

    private class Bracket(val previous: Crossing, val next: Crossing)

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

    /** Ties hold on the elapsed half, so a crossing reads as 0:00 past it. */
    private fun isNearerPrevious(now: Double, ends: Bracket): Boolean =
      now - ends.previous.at <= ends.next.at - now

    /** A count from the previous crossing or down to the next, in the TypeScript's order of operations. */
    private fun count(now: Double, ends: Bracket, isElapsed: Boolean): HorizonTime {
      val previous = ends.previous
      val next = ends.next
      val sincePrevious = now - previous.at
      val untilNext = next.at - now

      val direction = if (isElapsed) HorizonDirection.ELAPSED else HorizonDirection.COUNTDOWN
      val chosen = if (isElapsed) previous else next
      val distanceMs = if (isElapsed) sincePrevious else untilNext
      val seconds = maxOf(0L, StrictMath.floor(distanceMs / 1000).toLong())

      // An elapsed count changes on the minute measured from its crossing, a
      // countdown on the minute measured to it. Seconds are floored, so a
      // count up changes as it reaches the next whole minute, and a count
      // down the millisecond after it leaves one.
      val untilMinuteTick =
        if (isElapsed) MINUTE_MS - (distanceMs % MINUTE_MS) else (distanceMs % MINUTE_MS) + 1

      // The display also changes hands at the first whole millisecond past
      // the phase midpoint, where the next crossing becomes the closer one (a
      // tie at the midpoint itself still reads as elapsed), and at that
      // crossing. Which comes next depends on the half of the phase, not on
      // which way this count runs.
      val untilSwitch =
        if (sincePrevious <= untilNext) {
          StrictMath.floor((previous.at + next.at) / 2) + 1 - now
        } else {
          untilNext
        }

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
        changesAt = instant(now + maxOf(1.0, minOf(untilMinuteTick, untilSwitch))),
      )
    }
  }
}

/** A calendar date with no time or zone. */
data class CalendarDate(val year: Int, /** 1–12. */ val month: Int, val day: Int) :
  Comparable<CalendarDate> {

  /** The date [days] after this one (before, for a negative count). */
  fun addingDays(days: Int): CalendarDate = fromCivilDays(civilDays + days)

  override fun compareTo(other: CalendarDate): Int = civilDays.compareTo(other.civilDays)

  /**
   * Days since 1970-01-01 in the proleptic Gregorian calendar (Howard
   * Hinnant's `days_from_civil`), the arithmetic JavaScript's `Date.UTC`
   * does.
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
      return CalendarDate(yoe + era * 400 + if (month <= 2) 1 else 0, month, day)
    }

    /**
     * The calendar date, at this longitude's mean solar time, that [instant]
     * falls on: how a cycle's date is named at the place itself, whatever
     * zone the device is in.
     */
    fun solar(instant: Long, longitude: Double): CalendarDate {
      val shifted = SunCalc.truncate(instant.toDouble() + solarOffsetMs(longitude))
      return fromCivilDays(StrictMath.floor(shifted / SunCalc.DAY_MS).toInt())
    }
  }
}

/**
 * One sunrise-to-sunrise cycle: daytime runs `sunrise` → `sunset`, nighttime
 * `sunset` → `nextSunrise`, all in Unix milliseconds.
 */
data class SunCycle(
  val date: CalendarDate,
  val sunrise: Long,
  val sunset: Long,
  val nextSunrise: Long,
) {
  companion object {
    /**
     * The cycle that starts with the sunrise on [date] at this place, or null
     * where the sun skips one of its three crossings.
     *
     * suncalc is handed that date's mean solar noon at this longitude: the
     * one instant unambiguously inside the date wherever the place is.
     */
    fun on(date: CalendarDate, coordinates: HorizonCoordinates): SunCycle? {
      val noon =
        date.civilDays.toDouble() * SunCalc.DAY_MS + 12 * HOUR_MS -
          solarOffsetMs(coordinates.longitude)
      // Each truncated to a whole millisecond, as `new Date(noon)` is there.
      val today =
        SunCalc.sunriseSunset(SunCalc.truncate(noon), coordinates.latitude, coordinates.longitude)
      val tomorrow =
        SunCalc.sunriseSunset(
          SunCalc.truncate(noon + SunCalc.DAY_MS),
          coordinates.latitude,
          coordinates.longitude,
        )
      val sunrise = today.rise ?: return null
      val sunset = today.set ?: return null
      val nextSunrise = tomorrow.rise ?: return null
      return SunCycle(date, instant(sunrise), instant(sunset), instant(nextSunrise))
    }

    /**
     * The cycle [instant] falls in, or null where the sun doesn't cross the
     * horizon around it.
     */
    fun containing(instant: Long, coordinates: HorizonCoordinates): SunCycle? {
      val solarDate = CalendarDate.solar(instant, coordinates.longitude)
      // Before the day's sunrise, the instant is in the previous date's night.
      for (offset in intArrayOf(0, -1, 1)) {
        val cycle = on(solarDate.addingDays(offset), coordinates) ?: continue
        if (cycle.sunrise <= instant && instant < cycle.nextSunrise) return cycle
      }
      return null
    }
  }
}

/**
 * One half of a sun cycle: daytime, sunrise to sunset, or nighttime, sunset
 * to the next sunrise. The face's ring fills through it, as the Apple Watch
 * face's and the Garmin face's do.
 */
data class SunPhase(
  val start: Long,
  val end: Long,
  val startCrossing: HorizonCrossing,
  val endCrossing: HorizonCrossing,
) {
  /** Sunrise to sunset. */
  val isDaytime: Boolean
    get() = startCrossing == HorizonCrossing.SUNRISE

  /** How far through the phase [instant] is, 0–1. */
  fun progress(instant: Long): Double =
    ((instant - start).toDouble() / (end - start).toDouble()).coerceIn(0.0, 1.0)

  companion object {
    /** The half of [cycle] that [instant] falls in. A moment at sunset starts the night, as the reading there is `0:00 pastset`. */
    fun of(cycle: SunCycle, instant: Long): SunPhase {
      val isDaytime = instant < cycle.sunset
      return SunPhase(
        start = if (isDaytime) cycle.sunrise else cycle.sunset,
        end = if (isDaytime) cycle.sunset else cycle.nextSunrise,
        startCrossing = if (isDaytime) HorizonCrossing.SUNRISE else HorizonCrossing.SUNSET,
        endCrossing = if (isDaytime) HorizonCrossing.SUNSET else HorizonCrossing.SUNRISE,
      )
    }

    /**
     * The phase [instant] falls in at a place, or null where no sun cycle
     * holds it, as in polar day or night.
     */
    fun containing(instant: Long, coordinates: HorizonCoordinates): SunPhase? =
      SunCycle.containing(instant, coordinates)?.let { of(it, instant) }
  }
}

// Shared arithmetic

private const val MINUTE_MS = 60_000.0
private const val HOUR_MS = 3_600_000.0

/** Milliseconds that mean solar time at [longitude] runs ahead of UTC. */
private fun solarOffsetMs(longitude: Double): Double = (longitude / 15) * HOUR_MS

/** Unix milliseconds truncated to a whole one, as JavaScript's `new Date(ms)` is. */
private fun instant(ms: Double): Long = SunCalc.truncate(ms).toLong()

/** A crossing in Unix milliseconds, as the arithmetic holds it. */
private class Crossing(val at: Double, val kind: HorizonCrossing)

/**
 * Every crossing in the three days around `now`, in order. Three because the
 * pair bracketing a moment can straddle a calendar boundary either way.
 */
private fun crossingsAround(now: Double, coordinates: HorizonCoordinates): List<Crossing> =
  listOf(-1.0, 0.0, 1.0)
    .flatMap { offsetDays ->
      val times =
        SunCalc.sunriseSunset(
          now + offsetDays * SunCalc.DAY_MS,
          coordinates.latitude,
          coordinates.longitude,
        )
      listOfNotNull(
        times.rise?.let { Crossing(it, HorizonCrossing.SUNRISE) },
        times.set?.let { Crossing(it, HorizonCrossing.SUNSET) },
      )
    }
    .sortedBy { it.at }
