import Foundation

/// One page of the calendar: a sun cycle where the sun crosses the horizon,
/// and a plain midnight-to-midnight day where it doesn't. Horizon Time has no
/// reading under midnight sun or polar night, and the site's implementation
/// deliberately returns nothing there rather than inventing one, so the app
/// falls back to the clock instead of showing a day that isn't real.
public enum Day: Hashable, Sendable {
  case sun(SunCycle)
  case midnight(date: CalendarDate, interval: DateInterval)

  /// The page for `date` at this place, reading midnight in `calendar`'s
  /// zone when it falls back.
  public static func on(
    _ date: CalendarDate, _ coordinates: HorizonCoordinates, calendar: Calendar
  ) -> Day {
    if let cycle = SunCycle.on(date, coordinates) { return .sun(cycle) }
    // Non-nil: the components are a real date, which every calendar has a
    // start for.
    let start = calendar.date(from: date.components())!
    let end = calendar.date(byAdding: .day, value: 1, to: start)!
    return .midnight(date: date, interval: DateInterval(start: start, end: end))
  }

  /// The date of the page `instant` falls on: its sun cycle's, or else its
  /// local date in `calendar`.
  public static func date(
    containing instant: Date, _ coordinates: HorizonCoordinates, calendar: Calendar
  ) -> CalendarDate {
    if let cycle = SunCycle.containing(instant, coordinates) { return cycle.date }
    let parts = calendar.dateComponents([.year, .month, .day], from: instant)
    return CalendarDate(year: parts.year!, month: parts.month!, day: parts.day!)
  }

  public var date: CalendarDate {
    switch self {
    case .sun(let cycle): cycle.date
    case .midnight(let date, _): date
    }
  }

  public var interval: DateInterval {
    switch self {
    case .sun(let cycle): cycle.interval
    case .midnight(_, let interval): interval
    }
  }
}
