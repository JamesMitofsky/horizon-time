import Foundation

// Keeping an event to the sun rather than the clock: where in a sun cycle it
// sits, so the same place can be found again on another date. Calendars only
// store clock times, so the app resolves these into one for each date.

/// The points of a sun cycle a time can be counted from.
public enum SunMark: String, Codable, CaseIterable, Sendable {
  case sunrise, solarNoon, sunset, solarMidnight, nextSunrise

  public func instant(in cycle: SunCycle) -> Date {
    switch self {
    case .sunrise: cycle.sunrise
    case .solarNoon: cycle.midday
    case .sunset: cycle.sunset
    case .solarMidnight:
      cycle.sunset.addingTimeInterval(cycle.nextSunrise.timeIntervalSince(cycle.sunset) / 2)
    case .nextSunrise: cycle.nextSunrise
    }
  }

  /// The one of `marks` closest to `instant`; the earlier of two as close.
  static func nearest(
    to instant: Date, in cycle: SunCycle, among marks: [SunMark] = SunMark.allCases
  ) -> SunMark {
    marks.min {
      abs($0.instant(in: cycle).timeIntervalSince(instant))
        < abs($1.instant(in: cycle).timeIntervalSince(instant))
    }!
  }

  var name: String {
    switch self {
    case .sunrise, .nextSunrise: "sunrise"
    case .solarNoon: "solar noon"
    case .sunset: "sunset"
    case .solarMidnight: "solar midnight"
    }
  }
}

/// What the person chooses to hold still from one date to another.
public enum SunTether: String, Codable, CaseIterable, Sendable {
  /// The time before or after the nearest of sunrise, solar noon, sunset
  /// and solar midnight.
  case nearestMark
  /// The same share of the way through the daylight, or the night.
  case daylightFraction
  /// The same Horizon Time reading: counted from sunrise or sunset.
  case reading
}

/// A place in a sun cycle, which every date's cycle has its own instant for.
public struct SunAnchor: Hashable, Codable, Sendable {
  public enum Position: Hashable, Codable, Sendable {
    /// `seconds` after the mark, or before it where negative.
    case offset(mark: SunMark, seconds: Double)
    /// `value`, 0–1, of the way through the daytime or the nighttime.
    case fraction(daytime: Bool, value: Double)
  }

  public let tether: SunTether
  public let position: Position

  /// Where `instant` sits in its cycle, held as `tether` says, with the date
  /// of that cycle. Nil where the sun doesn't cross the horizon around it.
  public static func capture(
    _ instant: Date, tether: SunTether, _ coordinates: HorizonCoordinates
  ) -> (anchor: SunAnchor, date: CalendarDate)? {
    guard let cycle = SunCycle.containing(instant, coordinates) else { return nil }

    func offset(among marks: [SunMark]) -> Position {
      let mark = SunMark.nearest(to: instant, in: cycle, among: marks)
      return .offset(mark: mark, seconds: instant.timeIntervalSince(mark.instant(in: cycle)).rounded())
    }

    let position: Position
    switch tether {
    case .nearestMark: position = offset(among: SunMark.allCases)
    case .reading: position = offset(among: [.sunrise, .sunset, .nextSunrise])
    case .daylightFraction:
      let phase = SunPhase(cycle, at: instant)
      position = .fraction(daytime: phase.isDaytime, value: phase.progress(at: instant))
    }
    return (SunAnchor(tether: tether, position: position), cycle.date)
  }

  /// The instant this place falls on in `date`'s cycle, to a whole second,
  /// or nil where that date has no cycle.
  public func instant(on date: CalendarDate, _ coordinates: HorizonCoordinates) -> Date? {
    guard let cycle = SunCycle.on(date, coordinates) else { return nil }
    switch position {
    case .offset(let mark, let seconds):
      return wholeSecond(mark.instant(in: cycle).addingTimeInterval(seconds), awayFrom: seconds)
    case .fraction(let daytime, let value):
      let start = daytime ? cycle.sunrise : cycle.sunset
      let end = daytime ? cycle.sunset : cycle.nextSunrise
      return wholeSecond(start.addingTimeInterval(end.timeIntervalSince(start) * value), awayFrom: 1)
    }
  }

  /// What's held, without how much: `Distance to solar noon`, `Percent
  /// through the daytime` or `Pastrise`. How the person chooses a tether,
  /// since the amount is the event's own time.
  public var tie: String {
    switch position {
    case .fraction(let daytime, _):
      return "Percent through the \(daytime ? "daytime" : "nighttime")"
    case .offset(let mark, let seconds):
      guard tether == .reading else { return "Distance to \(mark.name)" }
      return Self.label(mark, seconds).rawValue.prefix(1).uppercased()
        + Self.label(mark, seconds).rawValue.dropFirst()
    }
  }

  /// The Horizon Time label a reading counted `seconds` from `mark` has.
  private static func label(_ mark: SunMark, _ seconds: Double) -> HorizonLabel {
    HorizonLabel(
      direction: seconds >= 0 ? .elapsed : .countdown,
      crossing: mark == .sunset ? .sunset : .sunrise)
  }

  /// In words, e.g. `30 min before solar noon`, `48% through the daylight`
  /// or `4:15 pastrise`.
  public var summary: String {
    switch position {
    case .fraction(let daytime, let value):
      return "\(Int((value * 100).rounded()))% through the \(daytime ? "daylight" : "night")"
    case .offset(let mark, let seconds):
      let minutes = Int((abs(seconds) / 60).rounded(.down))
      if tether == .reading {
        let remainder = minutes % 60
        let label = Self.label(mark, seconds)
        return "\(minutes / 60):\(remainder < 10 ? "0" : "")\(remainder) \(label.rawValue)"
      }
      if minutes == 0 { return "At \(mark.name)" }
      let parts = [
        minutes >= 60 ? "\(minutes / 60) h" : nil, minutes % 60 > 0 ? "\(minutes % 60) min" : nil,
      ]
      let length = parts.compactMap { $0 }.joined(separator: " ")
      return "\(length) \(seconds >= 0 ? "after" : "before") \(mark.name)"
    }
  }
}

/// Rounds to a whole second away from the mark counted from, so a count that
/// reads whole minutes still reads them: calendars keep no finer than that.
func wholeSecond(_ instant: Date, awayFrom direction: Double) -> Date {
  Date(
    timeIntervalSinceReferenceDate: instant.timeIntervalSinceReferenceDate.rounded(
      direction >= 0 ? .up : .down))
}

/// Where a new event lands: quarter hours of Horizon Time rather than of the
/// clock, counted from the nearest mark, so solar noon, sunrise and sunset
/// can each be placed exactly.
public enum SunSnap {
  public static let step: TimeInterval = 15 * 60

  /// The snap point nearest `instant`; the clock's quarter hour where the
  /// sun doesn't cross the horizon.
  public static func nearest(_ instant: Date, _ coordinates: HorizonCoordinates) -> Date {
    guard let cycle = SunCycle.containing(instant, coordinates) else {
      return Date(
        timeIntervalSinceReferenceDate: (instant.timeIntervalSinceReferenceDate / step).rounded() * step)
    }
    let mark = SunMark.nearest(to: instant, in: cycle).instant(in: cycle)
    let offset = (instant.timeIntervalSince(mark) / step).rounded() * step
    return wholeSecond(mark.addingTimeInterval(offset), awayFrom: offset)
  }

  /// A `duration`-long interval starting at the snap point nearest `instant`,
  /// moved by whole steps to stay inside `extent` where it fits there.
  public static func interval(
    startingNear instant: Date, duration: TimeInterval, in extent: DateInterval,
    _ coordinates: HorizonCoordinates
  ) -> DateInterval {
    var start = nearest(instant, coordinates)
    while start < extent.start { start += step }
    while start.addingTimeInterval(duration) > extent.end, start.addingTimeInterval(-step) >= extent.start {
      start -= step
    }
    return DateInterval(start: start, duration: duration)
  }
}
