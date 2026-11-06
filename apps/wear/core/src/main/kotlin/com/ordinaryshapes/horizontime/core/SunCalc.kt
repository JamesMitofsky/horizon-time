package com.ordinaryshapes.horizontime.core

/**
 * The rise-and-set part of suncalc 2.0.2's `getTimes`, which the site's
 * Horizon Time (`packages/horizon-time`) is built on, ported line for line
 * from the Swift port (`apps/ios/HorizonTimeKit/Sources/HorizonTimeKit/SunCalc.swift`)
 * so all three agree to the millisecond; and the sun's place from its
 * `getPosition`. `fixtures/horizon-time.json` and `fixtures/sky.json` hold
 * the JavaScript's own answers, and the tests hold this to them.
 *
 * It works the way the JavaScript does, in Unix milliseconds as Doubles,
 * truncating to a whole millisecond wherever a JS `Date` would, and keeps
 * each formula's order of operations so rounding happens the same way.
 *
 * Every function of a double is `StrictMath`'s, which is fdlibm, the library
 * V8's `Math` is ported from: `kotlin.math` is `java.lang.Math`, whose
 * intrinsics may differ from it by an ulp.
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

  /** A rising and a setting, in Unix milliseconds; null for one the sun doesn't make. */
  data class Crossings(val rise: Double?, val set: Double?)

  /** The sun's apparent altitude and its azimuth clockwise from north, in degrees. */
  data class Position(val altitude: Double, val azimuth: Double)

  /**
   * Sunrise and sunset, in Unix milliseconds, for the UTC solar day [instant]
   * falls in; null for a crossing the sun doesn't make that day.
   */
  fun sunriseSunset(instant: Double, latitude: Double, longitude: Double): Crossings =
    crossings(instant, latitude, longitude, SUNRISE_ANGLE)

  /**
   * When the sun's centre reaches [angle] degrees, rising and setting, in
   * Unix milliseconds, for the UTC solar day [instant] falls in, as
   * `getTimes` takes each of its `times`; null for one the sun doesn't reach
   * that day.
   */
  fun crossings(instant: Double, latitude: Double, longitude: Double, angle: Double): Crossings {
    val lw = RAD * -longitude
    val phi = RAD * latitude
    // Observer height is always 0 here, so suncalc's height correction is
    // -0: kept so `angle + dh` rounds exactly as it does there.
    val dh = observerAngle(0.0)
    val d = jsRound(toDays(instant) - J0 - lw / (2 * Math.PI))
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
   * The sun's place in the sky, as suncalc's `getPosition` gives it, which
   * the site's sky (`apps/web/src/lib/sky.ts`) is painted from: its apparent
   * altitude, refraction included, and its azimuth clockwise from north.
   */
  fun position(instant: Double, latitude: Double, longitude: Double): Position {
    val lw = RAD * -longitude
    val phi = RAD * latitude
    val d = toDays(instant)
    // The position series run on Terrestrial Time, sidereal time on UT.
    val c = sunCoords(toDaysTT(d))
    val h = siderealTime(d, lw) - c.ra
    val alt = altitude(h, phi, c.dec)
    return Position((alt + astroRefraction(alt)) / RAD, azimuth(h, phi, c.dec))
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

  private fun azimuth(h: Double, phi: Double, dec: Double): Double =
    (StrictMath.atan2(
      StrictMath.sin(h),
      StrictMath.cos(h) * StrictMath.sin(phi) - StrictMath.tan(dec) * StrictMath.cos(phi),
    ) / RAD + 540) % 360

  /**
   * Meeus 16.4, in radians, for an altitude in radians; held at the
   * horizon's value below it, where the formula isn't valid.
   */
  private fun astroRefraction(altitude: Double): Double {
    val h = if (altitude < 0) 0.0 else altitude
    return 0.0002967 / StrictMath.tan(h + 0.00312536 / (h + 0.08901179))
  }

  private fun altitude(h: Double, phi: Double, dec: Double): Double =
    StrictMath.asin(
      StrictMath.sin(phi) * StrictMath.sin(dec) +
        StrictMath.cos(phi) * StrictMath.cos(dec) * StrictMath.cos(h)
    )

  private fun siderealTime(d: Double, lw: Double): Double =
    RAD * (280.46061837 + 360.98564736629 * d) - lw

  private class Coords(val ra: Double, val dec: Double)

  /** The sun's apparent right ascension and declination, Meeus ch. 25. */
  private fun sunCoords(d: Double): Coords {
    val t = d / 36525
    val l0 = RAD * (280.46646 + t * (36000.76983 + t * 0.0003032))
    val m = RAD * (357.52911 + t * (35999.05029 - t * 0.0001537))
    val sinM = StrictMath.sin(m)
    val cosM = StrictMath.cos(m)
    // The equation of centre, summed left to right as the JavaScript's
    // single expression is, so it rounds the same.
    val c =
      RAD *
        ((1.914602 - t * (0.004817 + t * 0.000014)) * sinM +
          (0.019993 - 0.000101 * t) * 2 * sinM * cosM +
          0.000289 * sinM * (3 - 4 * sinM * sinM))
    val om = RAD * (125.04 - 1934.136 * t)
    val l = l0 + c - RAD * (0.00569 + 0.00478 * StrictMath.sin(om))
    val meanObliquity = RAD * (23.439291 - t * (0.0130042 + t * (0.00000016 - t * 0.000000504)))
    val e = meanObliquity + RAD * 0.00256 * StrictMath.cos(om)
    return Coords(
      StrictMath.atan2(StrictMath.cos(e) * StrictMath.sin(l), StrictMath.cos(l)),
      StrictMath.asin(StrictMath.sin(e) * StrictMath.sin(l)),
    )
  }

  // Rise and set

  private fun observerAngle(height: Double): Double = -2.076 * StrictMath.sqrt(height) / 60

  /**
   * JavaScript's `Math.round`: the nearest integer, ties toward +∞. Kotlin's
   * `round` takes ties to even, and `Math.round` returns a Long.
   */
  fun jsRound(x: Double): Double {
    val floor = StrictMath.floor(x)
    return if (x - floor >= 0.5) floor + 1 else floor
  }

  /** Toward zero, as JavaScript's `Date` truncates. */
  internal fun truncate(x: Double): Double = if (x < 0) StrictMath.ceil(x) else StrictMath.floor(x)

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
   * When the sun reaches altitude [h0] on one side of transit (−1 rise, +1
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
    val cosH0 =
      (StrictMath.sin(h0) - StrictMath.sin(phi) * StrictMath.sin(decT)) /
        (StrictMath.cos(phi) * StrictMath.cos(decT))
    if (cosH0 < -1 || cosH0 > 1) return Double.NaN

    var d = dt + sign * StrictMath.acos(cosH0) / (2 * Math.PI)
    for (i in 0 until 2) {
      val c = sunCoords(toDaysTT(d))
      val h = wrapPi(siderealTime(d, lw) - c.ra)
      val alt = altitude(h, phi, c.dec)
      val sinH = StrictMath.cos(phi) * StrictMath.cos(c.dec) * StrictMath.sin(h)
      if (Math.abs(sinH) < 1e-6) break
      d += (alt - h0) / (2 * Math.PI * sinH)
    }
    return d
  }
}
