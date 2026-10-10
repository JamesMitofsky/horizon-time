import Foundation

/// The rise-and-set part of suncalc 2.0.2's `getTimes`, which the site's
/// Horizon Time (`packages/horizon-time`) is built on, ported line for line so
/// the two agree to the millisecond; and the elevation from its `getPosition`.
/// `fixtures/horizon-time.json` holds the JavaScript's own answers, and the
/// tests hold this to them.
///
/// It works the way the JavaScript does, in Unix milliseconds as `Double`s,
/// rather than in `Date`s. That way the one place JavaScript's arithmetic
/// differs from Swift's can be copied exactly: every JS `Date` is truncated
/// to a whole millisecond (`fromJulian`). The order of operations in each
/// formula is kept as written too, so rounding happens the same way in both.
///
/// The crossings are taken at Horizon Time's `CROSSING_ALTITUDE` rather than
/// suncalc's rounded -0.833°: the sun's centre 50′ below the horizon, 34′ of
/// refraction plus 16′ of semidiameter, the USNO convention it adopts.
enum SunCalc {
  static let dayMs = 86_400_000.0

  private static let rad = Double.pi / 180
  private static let J1970 = 2_440_588.0
  private static let J2000 = 2_451_545.0
  private static let J0 = 0.0009
  static let sunriseAngle = -50.0 / 60
  /// The edge of the golden hour, `getTimes`' `goldenHourEnd` and
  /// `goldenHour`.
  static let goldenHourAngle = 6.0
  /// The end of nautical twilight, `getTimes`' `nauticalDawn` and
  /// `nauticalDusk`.
  static let nauticalAngle = -12.0

  /// Sunrise and sunset, in Unix milliseconds, for the UTC solar day `instant`
  /// falls in; nil for a crossing the sun doesn't make that day.
  static func sunriseSunset(
    atMs instant: Double, latitude: Double, longitude: Double
  ) -> (sunrise: Double?, sunset: Double?) {
    let times = crossings(atMs: instant, latitude: latitude, longitude: longitude, angle: sunriseAngle)
    return (times.rise, times.set)
  }

  /// When the sun's centre reaches `angle` degrees, rising and setting, in
  /// Unix milliseconds, for the UTC solar day `instant` falls in, as
  /// `getTimes` takes each of its `times`; nil for one the sun doesn't
  /// reach that day.
  static func crossings(
    atMs instant: Double, latitude: Double, longitude: Double, angle: Double
  ) -> (rise: Double?, set: Double?) {
    let lw = rad * -longitude
    let phi = rad * latitude
    // Observer height is always 0 here, so suncalc's height correction is
    // -0: kept so `angle + dh` rounds exactly as it does there.
    let dh = observerAngle(height: 0)
    let d = jsRound(toDays(instant) - J0 - lw / (2 * Double.pi))
    let dt = solarTransit(d + J0 + lw / (2 * Double.pi), lw: lw)
    let dec = sunCoords(toDaysTT(dt)).dec

    let h0 = (angle + dh) * rad
    let jrise = getSetJ(h0: h0, dt: dt, sign: -1, lw: lw, phi: phi, decT: dec)
    let jset = getSetJ(h0: h0, dt: dt, sign: 1, lw: lw, phi: phi, decT: dec)
    return (
      jrise.isNaN ? nil : fromJulian(jrise + J2000),
      jset.isNaN ? nil : fromJulian(jset + J2000)
    )
  }

  /// The sun's true elevation, in degrees above the horizon, at `instant`
  /// (Unix milliseconds): suncalc's `getPosition(…).altitude` without the
  /// refraction it adds, which is the elevation `getTimes`' angles are
  /// measured in.
  static func altitude(atMs instant: Double, latitude: Double, longitude: Double) -> Double {
    let lw = rad * -longitude
    let phi = rad * latitude
    let d = toDays(instant)
    let c = sunCoords(toDaysTT(d))
    let H = siderealTime(d, lw) - c.ra
    return altitude(H, phi, c.dec) / rad
  }

  // MARK: - Date conversions

  /// JavaScript's `new Date(x)` truncates its argument to a whole millisecond.
  private static func fromJulian(_ j: Double) -> Double {
    ((j + 0.5 - J1970) * dayMs).rounded(.towardZero)
  }

  private static func toDays(_ ms: Double) -> Double {
    ms / dayMs - 0.5 + J1970 - J2000
  }

  /// ΔT = TT − UT in seconds (Espenak & Meeus polynomial fits).
  private static func deltaT(_ d: Double) -> Double {
    let y = 2000 + d / 365.2425
    var t: Double
    if y < 1920 {
      t = y - 1900
      return -2.79 + t * (1.494119 + t * (-0.0598939 + t * (0.0061966 - t * 0.000197)))
    }
    if y < 1941 {
      t = y - 1920
      return 21.20 + t * (0.84493 + t * (-0.076100 + t * 0.0020936))
    }
    if y < 1961 {
      t = y - 1950
      return 29.07 + t * (0.407 + t * (-1.0 / 233.0 + t / 2547.0))
    }
    if y < 1986 {
      t = y - 1975
      return 45.45 + t * (1.067 + t * (-1.0 / 260.0 - t / 718.0))
    }
    if y < 2005 {
      t = y - 2000
      return 63.86
        + t * (0.3345 + t * (-0.060374 + t * (0.0017275 + t * (0.000651814 + t * 0.00002373599))))
    }
    if y < 2050 {
      t = y - 2000
      return 62.92 + t * (0.32217 + t * 0.005589)
    }
    t = (y - 1820) / 100
    return -20 + 32 * t * t - 0.5628 * (2150 - y)
  }

  private static func toDaysTT(_ d: Double) -> Double {
    d + deltaT(d) / 86400
  }

  // MARK: - Position

  /// The sun's place in the sky, as suncalc's `getPosition` gives it, which
  /// the site's sky (`apps/web/src/lib/sky.ts`) is painted from: its apparent
  /// altitude, refraction included, and its azimuth clockwise from north, both
  /// in degrees. `fixtures/sky.json` holds the JavaScript's own answers.
  static func position(
    atMs instant: Double, latitude: Double, longitude: Double
  ) -> (altitude: Double, azimuth: Double) {
    let lw = rad * -longitude
    let phi = rad * latitude
    let d = toDays(instant)
    // The position series run on Terrestrial Time, sidereal time on UT.
    let c = sunCoords(toDaysTT(d))
    let H = siderealTime(d, lw) - c.ra
    let h = altitude(H, phi, c.dec)
    return ((h + astroRefraction(h)) / rad, azimuth(H, phi, c.dec))
  }

  private static func azimuth(_ H: Double, _ phi: Double, _ dec: Double) -> Double {
    (atan2(sin(H), cos(H) * sin(phi) - tan(dec) * cos(phi)) / rad + 540)
      .truncatingRemainder(dividingBy: 360)
  }

  /// Meeus 16.4, in radians, for an altitude in radians; held at the
  /// horizon's value below it, where the formula isn't valid.
  private static func astroRefraction(_ altitude: Double) -> Double {
    let h = altitude < 0 ? 0 : altitude
    return 0.0002967 / tan(h + 0.00312536 / (h + 0.08901179))
  }

  private static func altitude(_ H: Double, _ phi: Double, _ dec: Double) -> Double {
    asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H))
  }

  private static func siderealTime(_ d: Double, _ lw: Double) -> Double {
    rad * (280.46061837 + 360.98564736629 * d) - lw
  }

  /// The sun's apparent right ascension and declination, Meeus ch. 25.
  private static func sunCoords(_ d: Double) -> (ra: Double, dec: Double) {
    let t = d / 36525
    let L0 = rad * (280.46646 + t * (36000.76983 + t * 0.0003032))
    let M = rad * (357.52911 + t * (35999.05029 - t * 0.0001537))
    let sinM = sin(M)
    let cosM = cos(M)
    // The equation of centre, in three terms summed left to right as the
    // JavaScript's single expression is, so it rounds the same; split only to
    // spare the type checker.
    let c1: Double = (1.914602 - t * (0.004817 + t * 0.000014)) * sinM
    let c2: Double = (0.019993 - 0.000101 * t) * 2 * sinM * cosM
    let c3: Double = 0.000289 * sinM * (3 - 4 * sinM * sinM)
    let C = rad * (c1 + c2 + c3)
    let Om = rad * (125.04 - 1934.136 * t)
    let L = L0 + C - rad * (0.00569 + 0.00478 * sin(Om))
    let meanObliquity: Double = rad * (23.439291 - t * (0.0130042 + t * (0.00000016 - t * 0.000000504)))
    let e = meanObliquity + rad * 0.00256 * cos(Om)
    return (
      atan2(cos(e) * sin(L), cos(L)),
      asin(sin(e) * sin(L))
    )
  }

  // MARK: - Rise and set

  private static func observerAngle(height: Double) -> Double {
    -2.076 * height.squareRoot() / 60
  }

  /// JavaScript's `Math.round`: the nearest integer, ties toward +∞. Swift's
  /// `.rounded()` takes ties away from zero, which differs for negative halves.
  static func jsRound(_ x: Double) -> Double {
    let floor = x.rounded(.down)
    return x - floor >= 0.5 ? floor + 1 : floor
  }

  /// An angle wrapped to (−π, π].
  private static func wrapPi(_ a: Double) -> Double {
    a - 2 * Double.pi * jsRound(a / (2 * Double.pi))
  }

  private static func solarTransit(_ dtIn: Double, lw: Double) -> Double {
    var dt = dtIn
    for _ in 0..<3 {
      let H = wrapPi(siderealTime(dt, lw) - sunCoords(toDaysTT(dt)).ra)
      dt -= H / (2 * Double.pi)
    }
    return dt
  }

  /// When the sun reaches altitude `h0` on one side of transit (−1 rise, +1
  /// set), or NaN where it never does that day.
  private static func getSetJ(
    h0: Double, dt: Double, sign: Double, lw: Double, phi: Double, decT: Double
  ) -> Double {
    let cosH0 = (sin(h0) - sin(phi) * sin(decT)) / (cos(phi) * cos(decT))
    if cosH0 < -1 || cosH0 > 1 { return .nan }

    var d = dt + sign * acos(cosH0) / (2 * Double.pi)
    for _ in 0..<2 {
      let c = sunCoords(toDaysTT(d))
      let H = wrapPi(siderealTime(d, lw) - c.ra)
      let h = altitude(H, phi, c.dec)
      let sinH = cos(phi) * cos(c.dec) * sin(H)
      if abs(sinH) < 1e-6 { break }
      d += (h - h0) / (2 * Double.pi * sinH)
    }
    return d
  }
}
