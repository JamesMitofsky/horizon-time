import Foundation

// Horizon Time (LHST), ported from packages/horizon-time/src/horizon-time.ts,
// which is the specification: read it for the reasoning behind each rule. This
// file keeps its structure and names so the two can be compared side by side,
// and fixtures/horizon-time.json holds the TypeScript's own answers for the
// tests to check this against.
//
// A sun cycle runs sunrise to sunrise, split by sunset into daytime and
// nighttime. A reading counts up from the crossing just passed until the next
// one is closer, then counts down to that one:
// pastrise → tilset → pastset → tilrise.
//
// Like SunCalc, the arithmetic is done in whole Unix milliseconds, which is
// how JavaScript holds every Date. Dates only appear at the API's edges.

public struct HorizonCoordinates: Hashable, Codable, Sendable {
  public var latitude: Double
  public var longitude: Double

  public init(latitude: Double, longitude: Double) {
    self.latitude = latitude
    self.longitude = longitude
  }
}

public enum HorizonCrossing: String, Sendable {
  case sunrise, sunset
}

public enum HorizonDirection: String, Sendable {
  case elapsed, countdown
}

/// Every label, in the order a sun cycle reads them.
public enum HorizonLabel: String, CaseIterable, Sendable {
  case pastrise, tilset, pastset, tilrise

  init(direction: HorizonDirection, crossing: HorizonCrossing) {
    switch (direction, crossing) {
    case (.elapsed, .sunrise): self = .pastrise
    case (.elapsed, .sunset): self = .pastset
    case (.countdown, .sunrise): self = .tilrise
    case (.countdown, .sunset): self = .tilset
    }
  }

  /// Two-letter uppercase abbreviation (`PR`, `TS`, `PS`, `TR`) for compact layouts.
  public var short: String {
    switch self {
    case .pastrise: "PR"
    case .tilset: "TS"
    case .pastset: "PS"
    case .tilrise: "TR"
    }
  }
}

/// One reading of Horizon Time.
public struct HorizonTime: Hashable, Sendable {
  public let label: HorizonLabel
  public let direction: HorizonDirection
  /// The crossing the label names: the nearer of the two either side.
  public let crossing: Date
  public let crossingKind: HorizonCrossing
  /// Whole seconds between the instant and that crossing. Never negative.
  public let seconds: Int
  /// Unsigned clock form, e.g. `4:30`. The label says which way it runs.
  public let display: String
  /// When `display` next changes: the coming minute tick, or the switch to
  /// the other half of the phase, whichever comes first.
  public let changesAt: Date

  /// The display and the label together, e.g. `4:30 pastrise`.
  public var text: String { "\(display) \(label.rawValue)" }

  /// Horizon Time at a place, or nil where the sun doesn't cross the horizon
  /// often enough to bracket the instant.
  public static func at(_ moment: Date, _ coordinates: HorizonCoordinates) -> HorizonTime? {
    let now = epochMs(moment)
    guard let ends = bracket(now, coordinates) else { return nil }
    // Ties hold on the elapsed half, so a crossing reads as 0:00 past it.
    let isElapsed = now - ends.previous.at <= ends.next.at - now
    return HorizonTime(now: now, between: ends, isElapsed: isElapsed)
  }
}

// What `at` is built from, and the pair's other half.
extension HorizonTime {
  /// The other half of the standard's pair, `horizonFlipside` in the
  /// TypeScript: the same instant counted the other way, to or from the
  /// farther crossing. Beside `5:18 pastset` it reads `7:11 tilrise`, and the
  /// two together are the phase's length. Nil wherever `at` is.
  ///
  /// It changes hands when the reading does: at the phase's midpoint the
  /// reading turns from counting up to counting down and this the other way,
  /// and at the next crossing both start over on the next phase.
  public static func flipside(at moment: Date, _ coordinates: HorizonCoordinates) -> HorizonTime? {
    let now = epochMs(moment)
    guard let ends = bracket(now, coordinates) else { return nil }
    // The reading's own half, chosen as `at` chooses it; this takes the other.
    let readingIsElapsed = now - ends.previous.at <= ends.next.at - now
    return HorizonTime(now: now, between: ends, isElapsed: !readingIsElapsed)
  }

  /// The crossings either side of `now`: the last at or before it and the
  /// first after, or nil where the sun doesn't make both.
  private static func bracket(_ now: Double, _ coordinates: HorizonCoordinates)
    -> (previous: Crossing, next: Crossing)?
  {
    let crossings = crossingsAround(now, coordinates)
    guard let previous = crossings.last(where: { $0.at <= now }),
      let next = crossings.first(where: { $0.at > now })
    else { return nil }
    return (previous, next)
  }

  /// A count from the previous crossing or down to the next, in the
  /// TypeScript's order of operations.
  private init(now: Double, between ends: (previous: Crossing, next: Crossing), isElapsed: Bool) {
    let (previous, next) = ends
    let sincePrevious = now - previous.at
    let untilNext = next.at - now

    let direction: HorizonDirection = isElapsed ? .elapsed : .countdown
    let chosen = isElapsed ? previous : next
    let distanceMs = isElapsed ? sincePrevious : untilNext
    let seconds = max(0, Int((distanceMs / 1000).rounded(.down)))

    // An elapsed count changes on the minute measured from its crossing, a
    // countdown on the minute measured to it. Seconds are floored, so a
    // count up changes as it reaches the next whole minute, and a count down
    // the millisecond after it leaves one.
    let minuteRemainder = distanceMs.truncatingRemainder(dividingBy: minuteMs)
    let untilMinuteTick = isElapsed ? minuteMs - minuteRemainder : minuteRemainder + 1

    // The display also changes hands at the first whole millisecond past the
    // phase midpoint, where the next crossing becomes the closer one (a tie
    // at the midpoint itself still reads as elapsed), and at that crossing.
    // Which comes next depends on the half of the phase, not on which way
    // this count runs: the flipside is in the same half, counting the other
    // way.
    let untilSwitch =
      sincePrevious <= untilNext
      ? ((previous.at + next.at) / 2).rounded(.down) + 1 - now
      : untilNext

    let totalMinutes = seconds / 60
    let hours = totalMinutes / 60
    let minutes = totalMinutes % 60

    self.init(
      label: HorizonLabel(direction: direction, crossing: chosen.kind),
      direction: direction,
      crossing: instant(ms: chosen.at),
      crossingKind: chosen.kind,
      seconds: seconds,
      display: "\(hours):\(minutes < 10 ? "0" : "")\(minutes)",
      changesAt: instant(ms: now + max(1, min(untilMinuteTick, untilSwitch)))
    )
  }
}

/// A calendar date with no time or zone.
public struct CalendarDate: Hashable, Comparable, Codable, Sendable {
  public var year: Int
  /// 1–12.
  public var month: Int
  public var day: Int

  public init(year: Int, month: Int, day: Int) {
    self.year = year
    self.month = month
    self.day = day
  }

  /// The date `days` after this one (before, for a negative count).
  public func adding(days: Int) -> CalendarDate {
    CalendarDate(civilDays: civilDays + days)
  }

  /// This date in a calendar, e.g. to read it as a local date there.
  public func components() -> DateComponents {
    DateComponents(year: year, month: month, day: day)
  }

  public static func < (a: CalendarDate, b: CalendarDate) -> Bool {
    a.civilDays < b.civilDays
  }

  /// Days since 1970-01-01 in the proleptic Gregorian calendar (Howard
  /// Hinnant's `days_from_civil`), the arithmetic JavaScript's `Date.UTC`
  /// does, without needing a `Calendar`.
  var civilDays: Int {
    let y = month <= 2 ? year - 1 : year
    let era = (y >= 0 ? y : y - 399) / 400
    let yoe = y - era * 400
    let mp = (month + 9) % 12
    let doy = (153 * mp + 2) / 5 + day - 1
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
    return era * 146_097 + doe - 719_468
  }

  init(civilDays z: Int) {
    let z = z + 719_468
    let era = (z >= 0 ? z : z - 146_096) / 146_097
    let doe = z - era * 146_097
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100)
    let mp = (5 * doy + 2) / 153
    let day = doy - (153 * mp + 2) / 5 + 1
    let month = mp < 10 ? mp + 3 : mp - 9
    self.init(year: yoe + era * 400 + (month <= 2 ? 1 : 0), month: month, day: day)
  }

  /// The calendar date, at this longitude's mean solar time, that `instant`
  /// falls on: how a cycle's date is named at the place itself, whatever
  /// zone the device is in.
  public static func solar(of instant: Date, longitude: Double) -> CalendarDate {
    let shifted = (epochMs(instant) + solarOffsetMs(longitude)).rounded(.towardZero)
    return CalendarDate(civilDays: Int((shifted / SunCalc.dayMs).rounded(.down)))
  }
}

/// One sunrise-to-sunrise cycle: daytime runs `sunrise` → `sunset`, nighttime
/// `sunset` → `nextSunrise`.
public struct SunCycle: Hashable, Sendable {
  public let date: CalendarDate
  public let sunrise: Date
  public let sunset: Date
  public let nextSunrise: Date

  /// The cycle that starts with the sunrise on `date` at this place, or nil
  /// where the sun skips one of its three crossings.
  ///
  /// suncalc is handed that date's mean solar noon at this longitude: the one
  /// instant unambiguously inside the date wherever the place is.
  public static func on(_ date: CalendarDate, _ coordinates: HorizonCoordinates) -> SunCycle? {
    let noon =
      Double(date.civilDays) * SunCalc.dayMs + 12 * hourMs - solarOffsetMs(coordinates.longitude)
    // Each truncated to a whole millisecond, as `new Date(noon)` is there.
    let today = SunCalc.sunriseSunset(
      atMs: noon.rounded(.towardZero), latitude: coordinates.latitude,
      longitude: coordinates.longitude)
    let tomorrow = SunCalc.sunriseSunset(
      atMs: (noon + SunCalc.dayMs).rounded(.towardZero), latitude: coordinates.latitude,
      longitude: coordinates.longitude)
    guard let sunrise = today.sunrise, let sunset = today.sunset,
      let nextSunrise = tomorrow.sunrise
    else { return nil }
    return SunCycle(
      date: date, sunrise: instant(ms: sunrise), sunset: instant(ms: sunset),
      nextSunrise: instant(ms: nextSunrise))
  }

  /// The cycle `instant` falls in, or nil where the sun doesn't cross the
  /// horizon around it.
  public static func containing(_ instant: Date, _ coordinates: HorizonCoordinates) -> SunCycle? {
    let solarDate = CalendarDate.solar(of: instant, longitude: coordinates.longitude)
    // Before the day's sunrise, the instant is in the previous date's night.
    for offset in [0, -1, 1] {
      if let cycle = on(solarDate.adding(days: offset), coordinates),
        cycle.sunrise <= instant, instant < cycle.nextSunrise
      {
        return cycle
      }
    }
    return nil
  }

  public var interval: DateInterval { DateInterval(start: sunrise, end: nextSunrise) }

  /// Halfway from sunrise to sunset, where the reading stops counting up
  /// from sunrise (`pastrise`) and starts counting down to sunset
  /// (`tilset`). The night's halfway point is where the calendar's day
  /// turns over (`Day.top`).
  public var midday: Date { sunrise.addingTimeInterval(sunset.timeIntervalSince(sunrise) / 2) }

  /// Whole-hour marks through the cycle, each labelled as `HorizonTime.at`
  /// would read it: counting up from a phase's opening crossing through its
  /// first half, down to its closing crossing through the second. So marks
  /// are an hour apart except across each phase's midpoint, where the count
  /// switches crossings. The crossings themselves are not marks.
  public var hourMarks: [HorizonMark] {
    func marks(from start: Date, to end: Date, crossing: HorizonCrossing, next: HorizonCrossing)
      -> [HorizonMark]
    {
      let half = end.timeIntervalSince(start) / 2
      var result: [HorizonMark] = []
      // Up to and including the midpoint, where a tie reads as elapsed.
      var hours = 1
      while Double(hours) * 3600 <= half {
        result.append(
          HorizonMark(
            instant: start.addingTimeInterval(Double(hours) * 3600),
            label: HorizonLabel(direction: .elapsed, crossing: crossing), hours: hours))
        hours += 1
      }
      var countdown: [HorizonMark] = []
      hours = 1
      while Double(hours) * 3600 < half {
        countdown.append(
          HorizonMark(
            instant: end.addingTimeInterval(-Double(hours) * 3600),
            label: HorizonLabel(direction: .countdown, crossing: next), hours: hours))
        hours += 1
      }
      return result + countdown.reversed()
    }
    return marks(from: sunrise, to: sunset, crossing: .sunrise, next: .sunset)
      + marks(from: sunset, to: nextSunrise, crossing: .sunset, next: .sunrise)
  }
}

/// A whole number of hours since or until a crossing, for a timeline's gutter.
public struct HorizonMark: Hashable, Sendable {
  public let instant: Date
  public let label: HorizonLabel
  public let hours: Int

  /// E.g. `3:00`.
  public var display: String { "\(hours):00" }
}

// MARK: - Shared arithmetic

private let minuteMs = 60_000.0
private let hourMs = 3_600_000.0

/// Milliseconds that mean solar time at `longitude` runs ahead of UTC.
private func solarOffsetMs(_ longitude: Double) -> Double {
  (longitude / 15) * hourMs
}

/// An instant as JavaScript holds it: whole Unix milliseconds.
func epochMs(_ date: Date) -> Double {
  (date.timeIntervalSince1970 * 1000).rounded()
}

/// A Date from Unix milliseconds, truncated to a whole one as JavaScript's
/// `new Date(ms)` is.
func instant(ms: Double) -> Date {
  Date(timeIntervalSince1970: ms.rounded(.towardZero) / 1000)
}

/// A crossing in whole Unix milliseconds, as the arithmetic holds it.
private typealias Crossing = (at: Double, kind: HorizonCrossing)

/// Every crossing in the three days around `now`, in order. Three because the
/// pair bracketing a moment can straddle a calendar boundary either way.
private func crossingsAround(_ now: Double, _ coordinates: HorizonCoordinates) -> [Crossing] {
  [-1.0, 0, 1]
    .flatMap { offsetDays -> [Crossing] in
      let times = SunCalc.sunriseSunset(
        atMs: now + offsetDays * SunCalc.dayMs, latitude: coordinates.latitude,
        longitude: coordinates.longitude)
      var found: [Crossing] = []
      if let sunrise = times.sunrise { found.append((sunrise, .sunrise)) }
      if let sunset = times.sunset { found.append((sunset, .sunset)) }
      return found
    }
    .sorted { $0.at < $1.at }
}
