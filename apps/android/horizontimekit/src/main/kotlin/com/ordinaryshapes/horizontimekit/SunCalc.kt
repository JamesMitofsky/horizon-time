package com.ordinaryshapes.horizontimekit

import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan
import kotlin.math.truncate

/**
 * The rise-and-set part of suncalc 2.0.2's `getTimes`, which the site's
 * Horizon Time (`packages/horizon-time`) is built on, ported line for line so
 * the two agree to the millisecond; and the elevation from its `getPosition`.
 * `fixtures/horizon-time.json` holds the JavaScript's own answers, and the
 * tests hold this to them.
 *
 * Ported from the iOS app's `SunCalc.swift`, which ports the same JavaScript:
 * the three are kept side by side, in the same order and with the same names.
 *
 * It works the way the JavaScript does, in Unix milliseconds as `Double`s,
 * rather than in `Instant`s. That way the one place JavaScript's arithmetic
 * differs from Kotlin's can be copied exactly: every JS `Date` is truncated to
 * a whole millisecond (`fromJulian`). The order of operations in each formula
 * is kept as written too, so rounding happens the same way in both.
 *
 * The crossings are taken at Horizon Time's `CROSSING_ALTITUDE` rather than
 * suncalc's rounded -0.833°: the sun's centre 50′ below the horizon, 34′ of
 * refraction plus 16′ of semidiameter, the USNO convention it adopts.
 */
object SunCalc {
  const val DAY_MS = 86_400_000.0

  private const val RAD = Math.PI / 180
  private const val J1970 = 2_440_588.0
  private const val J2000 = 2_451_545.0
  private const val J0 = 0.0009
  const val SUNRISE_ANGLE = -50.0 / 60

  /** The edge of the golden hour, `getTimes`' `goldenHourEnd` and `goldenHour`. */
  const val GOLDEN_HOUR_ANGLE = 6.0

  /** The end of nautical twilight, `getTimes`' `nauticalDawn` and `nauticalDusk`. */
  const val NAUTICAL_ANGLE = -12.0

  /** When the sun crosses an angle on one solar day, rising and setting, in Unix ms. */
  data class Crossings(val rise: Double?, val set: Double?)

  /** The sun's place in the sky, both in degrees. */
  data class Position(val altitude: Double, val azimuth: Double)

  /**
   * Sunrise and sunset, in Unix milliseconds, for the UTC solar day `instant`
   * falls in; null for a crossing the sun doesn't make that day.
   */
  fun sunriseSunset(atMs: Double, latitude: Double, longitude: Double): Crossings =
    crossings(atMs, latitude, longitude, SUNRISE_ANGLE)

  /**
   * When the sun's centre reaches `angle` degrees, rising and setting, in Unix
   * milliseconds, for the UTC solar day `atMs` falls in, as `getTimes` takes
   * each of its `times`; null for one the sun doesn't reach that day.
   */
  fun crossings(atMs: Double, latitude: Double, longitude: Double, angle: Double): Crossings {
    val lw = RAD * -longitude
    val phi = RAD * latitude
    // Observer height is always 0 here, so suncalc's height correction is
    // -0: kept so `angle + dh` rounds exactly as it does there.
    val dh = observerAngle(0.0)
    val d = jsRound(toDays(atMs) - J0 - lw / (2 * Math.PI))
    val dt = solarTransit(d + J0 + lw / (2 * Math.PI), lw)
    val dec = sunCoords(toDaysTT(dt)).dec

    val h0 = (angle + dh) * RAD
    val jrise = getSetJ(h0, dt, -1.0, lw, phi, dec)
    val jset = getSetJ(h0, dt, 1.0, lw, phi, dec)
    return Crossings(
      if (jrise.isNaN()) null else fromJulian(jrise + J2000),
      if (jset.isNaN()) null else fromJulian(jset + J2000),
    )
  }

  /**
   * The sun's true elevation, in degrees above the horizon, at `atMs`:
   * suncalc's `getPosition(…).altitude` without the refraction it adds, which
   * is the elevation `getTimes`' angles are measured in.
   */
  fun altitude(atMs: Double, latitude: Double, longitude: Double): Double {
    val lw = RAD * -longitude
    val phi = RAD * latitude
    val d = toDays(atMs)
    val c = sunCoords(toDaysTT(d))
    val h = siderealTime(d, lw) - c.ra
    return altitudeOf(h, phi, c.dec) / RAD
  }

  // Date conversions

  /** JavaScript's `new Date(x)` truncates its argument to a whole millisecond. */
  private fun fromJulian(j: Double): Double = truncate((j + 0.5 - J1970) * DAY_MS)

  private fun toDays(ms: Double): Double = ms / DAY_MS - 0.5 + J1970 - J2000

  /** ΔT = TT − UT in seconds (Espenak & Meeus polynomial fits). */
  private fun deltaT(d: Double): Double {
    val y = 2000 + d / 365.2425
    val t: Double
    if (y < 1920) {
      t = y - 1900
      return -2.79 + t * (1.494119 + t * (-0.0598939 + t * (0.0061966 - t * 0.000197)))
    }
    if (y < 1941) {
      t = y - 1920
      return 21.20 + t * (0.84493 + t * (-0.076100 + t * 0.0020936))
    }
    if (y < 1961) {
      t = y - 1950
      return 29.07 + t * (0.407 + t * (-1.0 / 233.0 + t / 2547.0))
    }
    if (y < 1986) {
      t = y - 1975
      return 45.45 + t * (1.067 + t * (-1.0 / 260.0 - t / 718.0))
    }
    if (y < 2005) {
      t = y - 2000
      return 63.86 +
        t * (0.3345 + t * (-0.060374 + t * (0.0017275 + t * (0.000651814 + t * 0.00002373599))))
    }
    if (y < 2050) {
      t = y - 2000
      return 62.92 + t * (0.32217 + t * 0.005589)
    }
    t = (y - 1820) / 100
    return -20 + 32 * t * t - 0.5628 * (2150 - y)
  }

  private fun toDaysTT(d: Double): Double = d + deltaT(d) / 86400

  // Position

  /**
   * The sun's place in the sky, as suncalc's `getPosition` gives it, which the
   * site's sky (`apps/web/src/lib/sky.ts`) is painted from: its apparent
   * altitude, refraction included, and its azimuth clockwise from north, both
   * in degrees. `fixtures/sky.json` holds the JavaScript's own answers.
   */
  fun position(atMs: Double, latitude: Double, longitude: Double): Position {
    val lw = RAD * -longitude
    val phi = RAD * latitude
    val d = toDays(atMs)
    // The position series run on Terrestrial Time, sidereal time on UT.
    val c = sunCoords(toDaysTT(d))
    val hourAngle = siderealTime(d, lw) - c.ra
    val h = altitudeOf(hourAngle, phi, c.dec)
    return Position((h + astroRefraction(h)) / RAD, azimuth(hourAngle, phi, c.dec))
  }

  private fun azimuth(h: Double, phi: Double, dec: Double): Double =
    // Swift's truncatingRemainder and Kotlin's `%` on doubles are both C's fmod.
    (atan2(sin(h), cos(h) * sin(phi) - tan(dec) * cos(phi)) / RAD + 540) % 360

  /**
   * Meeus 16.4, in radians, for an altitude in radians; held at the horizon's
   * value below it, where the formula isn't valid.
   */
  private fun astroRefraction(altitude: Double): Double {
    val h = if (altitude < 0) 0.0 else altitude
    return 0.0002967 / tan(h + 0.00312536 / (h + 0.08901179))
  }

  /**
   * suncalc's `altitude(H, phi, dec)`, in radians. Swift tells it from the
   * public `altitude(atMs:latitude:longitude:)` by its argument labels;
   * Kotlin overloads by type alone, where the two are the same, so it has a
   * name of its own here.
   */
  private fun altitudeOf(h: Double, phi: Double, dec: Double): Double =
    asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(h))

  private fun siderealTime(d: Double, lw: Double): Double =
    RAD * (280.46061837 + 360.98564736629 * d) - lw

  private class Coords(val ra: Double, val dec: Double)

  /** The sun's apparent right ascension and declination, Meeus ch. 25. */
  private fun sunCoords(d: Double): Coords {
    val t = d / 36525
    val l0 = RAD * (280.46646 + t * (36000.76983 + t * 0.0003032))
    val m = RAD * (357.52911 + t * (35999.05029 - t * 0.0001537))
    val sinM = sin(m)
    val cosM = cos(m)
    // The equation of centre, in three terms summed left to right as the
    // JavaScript's single expression is, so it rounds the same.
    val c1 = (1.914602 - t * (0.004817 + t * 0.000014)) * sinM
    val c2 = (0.019993 - 0.000101 * t) * 2 * sinM * cosM
    val c3 = 0.000289 * sinM * (3 - 4 * sinM * sinM)
    val c = RAD * (c1 + c2 + c3)
    val om = RAD * (125.04 - 1934.136 * t)
    val l = l0 + c - RAD * (0.00569 + 0.00478 * sin(om))
    val meanObliquity = RAD * (23.439291 - t * (0.0130042 + t * (0.00000016 - t * 0.000000504)))
    val e = meanObliquity + RAD * 0.00256 * cos(om)
    return Coords(atan2(cos(e) * sin(l), cos(l)), asin(sin(e) * sin(l)))
  }

  // Rise and set

  private fun observerAngle(height: Double): Double = -2.076 * sqrt(height) / 60

  /**
   * JavaScript's `Math.round`: the nearest integer, ties toward +∞. Kotlin's
   * `round` takes ties to even, and `Math.round` returns a Long, so neither
   * stands in for it.
   */
  fun jsRound(x: Double): Double {
    val floor = floor(x)
    return if (x - floor >= 0.5) floor + 1 else floor
  }

  /** An angle wrapped to (−π, π]. */
  private fun wrapPi(a: Double): Double = a - 2 * Math.PI * jsRound(a / (2 * Math.PI))

  private fun solarTransit(dtIn: Double, lw: Double): Double {
    var dt = dtIn
    repeat(3) {
      val h = wrapPi(siderealTime(dt, lw) - sunCoords(toDaysTT(dt)).ra)
      dt -= h / (2 * Math.PI)
    }
    return dt
  }

  /**
   * When the sun reaches altitude `h0` on one side of transit (−1 rise, +1
   * set), or NaN where it never does that day.
   */
  private fun getSetJ(
    h0: Double,
    dt: Double,
    sign: Double,
    lw: Double,
    phi: Double,
    decT: Double,
  ): Double {
    val cosH0 = (sin(h0) - sin(phi) * sin(decT)) / (cos(phi) * cos(decT))
    if (cosH0 < -1 || cosH0 > 1) return Double.NaN

    var d = dt + sign * acos(cosH0) / (2 * Math.PI)
    for (i in 0 until 2) {
      val c = sunCoords(toDaysTT(d))
      val h = wrapPi(siderealTime(d, lw) - c.ra)
      val altitude = altitudeOf(h, phi, c.dec)
      val sinH = cos(phi) * cos(c.dec) * sin(h)
      if (abs(sinH) < 1e-6) break
      d += (altitude - h0) / (2 * Math.PI * sinH)
    }
    return d
  }
}
