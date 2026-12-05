import Foundation

// Entering a time as Horizon Time: a reading on a calendar page, and the clock
// instant it stands for there. A page runs from the middle of one night to the
// middle of the next (`Day.timeline`), so it reads tilrise, pastrise, tilset
// and pastset in that order, each once.

/// A whole minute of Horizon Time on one page of the calendar.
public struct HorizonMoment: Hashable, Sendable {
  /// The page's date.
  public var date: CalendarDate
  public var label: HorizonLabel
  /// Minutes since or until the crossing the label names.
  public var minutes: Int

  public init(date: CalendarDate, label: HorizonLabel, minutes: Int) {
    self.date = date
    self.label = label
    self.minutes = minutes
  }

  /// The labels in the order a page reads them.
  public static let pageOrder: [HorizonLabel] = [.tilrise, .pastrise, .tilset, .pastset]

  /// E.g. `3:00`.
  public var display: String {
    let remainder = minutes % 60
    return "\(minutes / 60):\(remainder < 10 ? "0" : "")\(remainder)"
  }

  /// E.g. `3:00 pastrise`.
  public var text: String { "\(display) \(label.rawValue)" }

  /// What `instant` reads, on the page that shows it, or nil where the sun
  /// doesn't cross the horizon.
  public static func of(
    _ instant: Date, _ coordinates: HorizonCoordinates, calendar: Calendar
  ) -> HorizonMoment? {
    guard let reading = HorizonTime.at(instant, coordinates) else { return nil }
    let moment = HorizonMoment(
      date: Day.date(onTimelineAt: instant, coordinates, calendar: calendar),
      label: reading.label, minutes: reading.seconds / 60)
    return moment.crossing(coordinates) == nil ? nil : moment
  }

  /// The most minutes `label` counts on `date`: as far as the middle of its
  /// daytime or night. Nil where the sun doesn't cross the horizon.
  public static func greatestMinutes(
    _ label: HorizonLabel, on date: CalendarDate, _ coordinates: HorizonCoordinates
  ) -> Int? {
    guard
      let half = HorizonMoment(date: date, label: label, minutes: 0).crossing(coordinates)?.half
    else { return nil }
    // Two seconds short of the middle: `instant` can run up to a second and a
    // half past the whole minute, and mustn't reach the far side.
    return max(0, Int((half - 2) / 60))
  }

  /// This moment with its minutes brought within what its page reads.
  public func clamped(_ coordinates: HorizonCoordinates) -> HorizonMoment {
    guard let most = Self.greatestMinutes(label, on: date, coordinates) else { return self }
    var moment = self
    moment.minutes = min(max(minutes, 0), most)
    return moment
  }

  /// The clock instant, to a whole second, that reads this moment, or nil
  /// where the sun doesn't cross the horizon.
  public func instant(_ coordinates: HorizonCoordinates) -> Date? {
    guard let crossing = crossing(coordinates) else { return nil }
    let seconds = Double(clamped(coordinates).minutes * 60)
    switch label {
    case .pastrise, .pastset:
      return wholeSecond(crossing.at.addingTimeInterval(seconds), awayFrom: 1)
    case .tilrise, .tilset:
      // Strictly before the crossing, which itself reads as past it.
      return wholeSecond(crossing.at.addingTimeInterval(-seconds - 0.5), awayFrom: -1)
    }
  }

  /// The crossing the label names on this page, and half the length of the
  /// daytime or night the count runs in.
  private func crossing(_ coordinates: HorizonCoordinates) -> (at: Date, half: TimeInterval)? {
    switch label {
    case .tilrise:
      // The night before the page's sunrise.
      guard let night = SunCycle.on(date.adding(days: -1), coordinates) else { return nil }
      return (night.nextSunrise, night.nextSunrise.timeIntervalSince(night.sunset) / 2)
    case .pastrise, .tilset:
      guard let cycle = SunCycle.on(date, coordinates) else { return nil }
      return (
        label == .pastrise ? cycle.sunrise : cycle.sunset,
        cycle.sunset.timeIntervalSince(cycle.sunrise) / 2)
    case .pastset:
      guard let cycle = SunCycle.on(date, coordinates) else { return nil }
      return (cycle.sunset, cycle.nextSunrise.timeIntervalSince(cycle.sunset) / 2)
    }
  }
}
