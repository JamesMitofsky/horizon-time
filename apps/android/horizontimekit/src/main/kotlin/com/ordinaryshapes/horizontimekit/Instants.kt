package com.ordinaryshapes.horizontimekit

import java.time.Duration
import java.time.Instant
import kotlin.math.floor
import kotlin.math.roundToLong

// The arithmetic the port shares, and the stretch of time it hands out.
//
// Inside, instants are Unix milliseconds as Doubles, which is how JavaScript
// holds every Date; at the API's edges they're `Instant`s. These convert
// between the two exactly as the iOS port's `epochMs` and `instant(ms:)` do.

/** An instant as JavaScript holds it: whole Unix milliseconds, to the nearest. */
fun epochMs(instant: Instant): Double {
  // `toEpochMilli` floors, negative instants included; the sub-millisecond
  // remainder then decides whether it rounds up, ties going up as Swift's
  // `.rounded()` takes them for every instant the app meets.
  val floor = instant.toEpochMilli()
  val remainder = instant.nano % 1_000_000
  return (if (remainder >= 500_000) floor + 1 else floor).toDouble()
}

/** An Instant from Unix milliseconds, truncated to a whole one as JavaScript's `new Date(ms)` is. */
fun instant(ms: Double): Instant = Instant.ofEpochMilli(ms.toLong())

/** An Instant from Unix seconds that may have a fraction, to the nanosecond. */
internal fun instantOfSeconds(seconds: Double): Instant {
  val whole = floor(seconds)
  val nanos = ((seconds - whole) * 1e9).roundToLong()
  return Instant.ofEpochSecond(whole.toLong(), nanos)
}

/** A length of time in seconds, with its fraction. */
val Duration.secondsDouble: Double
  get() = seconds + nano / 1e9

/** A length of time from seconds that may have a fraction, to the nanosecond. */
fun durationOfSeconds(seconds: Double): Duration {
  val whole = floor(seconds)
  val nanos = ((seconds - whole) * 1e9).roundToLong()
  return Duration.ofSeconds(whole.toLong(), nanos)
}

/** Seconds from `this` to `other`: negative where `other` comes first. */
fun Instant.secondsUntil(other: Instant): Double = Duration.between(this, other).secondsDouble

/** `this` moved on by `seconds`, which may have a fraction or be negative. */
fun Instant.plusSecondsDouble(seconds: Double): Instant = plus(durationOfSeconds(seconds))

/** Halfway from `this` to `other`. */
fun Instant.midpoint(other: Instant): Instant = plus(Duration.between(this, other).dividedBy(2))

/**
 * A stretch of time, from `start` to `end`, with both ends belonging to it:
 * Foundation's `DateInterval`, which the iOS port hands out.
 */
data class TimeSpan(val start: Instant, val end: Instant) {
  init {
    require(!end.isBefore(start)) { "A span can't end before it starts: $start – $end" }
  }

  val duration: Duration
    get() = Duration.between(start, end)

  /** Both ends included, as `DateInterval.contains` includes them. */
  operator fun contains(instant: Instant): Boolean = !instant.isBefore(start) && !instant.isAfter(end)

  companion object {
    fun of(start: Instant, duration: Duration): TimeSpan = TimeSpan(start, start.plus(duration))
  }
}

internal const val MINUTE_MS = 60_000.0
internal const val HOUR_MS = 3_600_000.0

/** Milliseconds that mean solar time at `longitude` runs ahead of UTC. */
internal fun solarOffsetMs(longitude: Double): Double = (longitude / 15) * HOUR_MS
