import Foundation

/// The equinoxes and solstices, ported from `packages/horizon-time/src/seasons.ts`,
/// which is the specification: Meeus's chapter 27, a mean instant from a
/// polynomial in the year corrected by 24 periodic terms, less ΔT to bring it
/// from Terrestrial Time to UTC. `fixtures/seasons.json` holds the
/// TypeScript's own answers, and the tests hold this to them.
///
/// Worked in Unix milliseconds as `Double`s, with the formulas' order of
/// operations as the TypeScript writes them, and rounded to a whole
/// millisecond as `Math.round` does, so the two agree to it.
public enum Seasons {
  /// The four instants a year the sun's apparent ecliptic longitude reaches a
  /// multiple of 90°, in the order they come.
  public enum Mark: String, CaseIterable, Hashable, Sendable {
    case marchEquinox, juneSolstice, septemberEquinox, decemberSolstice

    public var isEquinox: Bool { self == .marchEquinox || self == .septemberEquinox }

    /// The season this mark begins at `latitude`, by the astronomical
    /// reckoning: the March equinox begins spring in the northern hemisphere
    /// and autumn in the southern, and so on round. The equator, which has
    /// neither, is counted with the north.
    public func season(atLatitude latitude: Double) -> Season {
      let north: Season =
        switch self {
        case .marchEquinox: .spring
        case .juneSolstice: .summer
        case .septemberEquinox: .autumn
        case .decemberSolstice: .winter
        }
      return latitude >= 0 ? north : north.opposite
    }
  }

  public enum Season: String, Hashable, Sendable {
    case spring, summer, autumn, winter

    /// The season the other hemisphere has at the same time.
    var opposite: Season {
      switch self {
      case .spring: .autumn
      case .summer: .winter
      case .autumn: .spring
      case .winter: .summer
      }
    }
  }

  public struct Event: Hashable, Sendable {
    public let mark: Mark
    public let instant: Date
  }

  /// Meeus's table 27.B, for the years 1000 to 3000: each mark's mean
  /// instant, a Julian Ephemeris Day, as a polynomial in thousands of years
  /// from 2000, lowest power first.
  private static func mean(_ mark: Mark) -> [Double] {
    switch mark {
    case .marchEquinox: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057]
    case .juneSolstice: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.0003]
    case .septemberEquinox: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078]
    case .decemberSolstice: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032]
    }
  }

  /// Meeus's table 27.C: the periodic terms, each `A cos(B + C·T)`.
  private static let terms: [(a: Double, b: Double, c: Double)] = [
    (485, 324.96, 1934.136),
    (203, 337.23, 32964.467),
    (199, 342.08, 20.186),
    (182, 27.85, 445267.112),
    (156, 73.14, 45036.886),
    (136, 171.52, 22518.443),
    (77, 222.54, 65928.934),
    (74, 296.72, 3034.906),
    (70, 243.58, 9037.513),
    (58, 119.81, 33718.147),
    (52, 297.17, 150.678),
    (50, 21.02, 2281.226),
    (45, 247.54, 29929.562),
    (44, 325.15, 31555.956),
    (29, 60.93, 4443.417),
    (18, 155.12, 67555.328),
    (17, 288.79, 4562.452),
    (16, 198.04, 62894.029),
    (14, 199.76, 31436.921),
    (12, 95.39, 14577.848),
    (12, 287.11, 31931.756),
    (12, 320.81, 34777.259),
    (9, 227.73, 1222.114),
    (8, 15.45, 16859.074),
  ]

  private static let rad = Double.pi / 180
  private static let J2000 = 2451545.0
  /// The Julian Day of the Unix epoch, 1970-01-01T00:00Z.
  private static let unixEpochJD = 2440587.5

  /// The polynomial with coefficients `c`, lowest power first, at `x`, by
  /// Horner's rule.
  private static func horner(_ x: Double, _ c: [Double]) -> Double {
    var value = 0.0
    for coefficient in c.reversed() { value = value * x + coefficient }
    return value
  }

  /// Meeus's algorithm 27: `mark`'s Julian Ephemeris Day in `year`.
  private static func ephemerisDay(year: Int, _ mark: Mark) -> Double {
    let mean = horner(Double(year - 2000) / 1000, mean(mark))
    let t = (mean - J2000) / 36525
    let w = (35999.373 * t - 2.47) * rad
    let dLambda = 1 + 0.0334 * cos(w) + 0.0007 * cos(2 * w)
    var s = 0.0
    for term in terms { s += term.a * cos((term.b + term.c * t) * rad) }
    return mean + (0.00001 * s) / dLambda
  }

  /// ΔT, Terrestrial Time less UT, in seconds, in `year`: Espenak and
  /// Meeus's polynomial for 2005–2050, held at its 2017 value from then on,
  /// as the specification explains.
  static func deltaT(year: Int) -> Double {
    let t = Double(min(year, 2017) - 2000)
    return 62.92 + 0.32217 * t + 0.005589 * t * t
  }

  /// `mark`'s instant in `year`, in whole Unix milliseconds.
  static func instantMs(year: Int, _ mark: Mark) -> Double {
    let jde = ephemerisDay(year: year, mark)
    return SunCalc.jsRound((jde - unixEpochJD) * SunCalc.dayMs - deltaT(year: year) * 1000)
  }

  /// `mark`'s instant in `year`.
  public static func instant(year: Int, _ mark: Mark) -> Date {
    // Module-qualified: the bare name would find this function, not the
    // module's, which converts milliseconds as JavaScript's `Date` does.
    HorizonTimeKit.instant(ms: instantMs(year: year, mark))
  }

  /// The year's equinoxes and solstices, in order.
  public static func of(year: Int) -> [Event] {
    Mark.allCases.map { Event(mark: $0, instant: instant(year: year, $0)) }
  }

  /// Every equinox and solstice from `interval`'s start up to, not
  /// including, its end, in order.
  public static func within(_ interval: DateInterval) -> [Event] {
    // A mark falls in its own UTC year wherever it's seen from: the
    // earliest is never before March 19th, and the latest never after
    // December 22nd.
    func year(_ date: Date) -> Int {
      CalendarDate(civilDays: Int((epochMs(date) / SunCalc.dayMs).rounded(.down))).year
    }
    return (year(interval.start)...year(interval.end)).flatMap(of(year:)).filter {
      interval.start <= $0.instant && $0.instant < interval.end
    }
  }
}
