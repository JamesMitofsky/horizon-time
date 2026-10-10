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

// MARK: - The timeline's span

extension Day {
  /// How much of the night a sun day's timeline shows above its sunrise, and
  /// above an event that starts before that.
  public static let lead: TimeInterval = 60 * 60

  /// When an event has to start to pull this page's timeline up above its
  /// usual hour before sunrise: from the middle of the night before, where
  /// Horizon Time stops counting from the last sunset and starts counting
  /// down to this sunrise (`tilrise`), up to the sunrise itself. So a 6:30
  /// train before an 8:10 winter sunrise opens the day it's part of, while a
  /// 23:00 film stays at the end of the day before.
  ///
  /// Never later than the hour before sunrise, which the timeline shows
  /// anyway. Without a night before to halve (just after polar night), it's
  /// that hour alone. Empty at the start of a midnight page, which shows no
  /// lead.
  public func morning(_ coordinates: HorizonCoordinates) -> DateInterval {
    guard case .sun(let cycle) = self else {
      return DateInterval(start: interval.start, duration: 0)
    }
    let leadStart = cycle.sunrise.addingTimeInterval(-Self.lead)
    guard let previous = SunCycle.on(cycle.date.adding(days: -1), coordinates),
      previous.sunset < cycle.sunrise
    else { return DateInterval(start: leadStart, end: cycle.sunrise) }
    let midnight = previous.sunset.addingTimeInterval(cycle.sunrise.timeIntervalSince(previous.sunset) / 2)
    return DateInterval(start: min(midnight, leadStart), end: cycle.sunrise)
  }

  /// Where this page's timeline begins: an hour before sunrise, or an hour
  /// before the first event that starts in its `morning`, whichever is
  /// earlier. A midnight page begins at midnight.
  ///
  /// `eventStarts` gives the start of every timed event that starts in an
  /// interval; it's only asked about this page's morning.
  public func top(
    _ coordinates: HorizonCoordinates, eventStarts: (DateInterval) -> [Date]
  ) -> Date {
    guard case .sun(let cycle) = self else { return interval.start }
    let morning = morning(coordinates)
    let first = eventStarts(morning).filter { morning.start <= $0 && $0 < morning.end }.min()
    return min(cycle.sunrise, first ?? cycle.sunrise).addingTimeInterval(-Self.lead)
  }

  /// The span this page's timeline shows: from its `top` down to the next
  /// page's, so consecutive pages meet without overlapping and every instant
  /// is on exactly one of them. A sun day therefore ends an hour or more
  /// before its next sunrise, which opens the next page instead.
  ///
  /// Where the next page's top doesn't come after this one's, which only a
  /// switch between sun days and midnight days in a zone far from its solar
  /// time could bring about, this page runs to its own end instead.
  public func timeline(
    next: Day, _ coordinates: HorizonCoordinates, eventStarts: (DateInterval) -> [Date]
  ) -> DateInterval {
    let top = top(coordinates, eventStarts: eventStarts)
    let bottom = next.top(coordinates, eventStarts: eventStarts)
    return DateInterval(start: top, end: bottom > top ? bottom : interval.end)
  }

  /// How far above its sunrise a sun day's `window` reaches at the least,
  /// where the night is long enough.
  public static let reach: TimeInterval = 4 * 60 * 60

  /// The span this page's timeline can be scrolled through: its `timeline`,
  /// and above that the rest of the night before up to its middle, where
  /// readings start counting down to this sunrise. The timeline still opens
  /// the page and decides which page an instant belongs to. What's above it
  /// is the end of the page before, there for context, and holds nothing
  /// that starts there but the ends of that page's events, since any event
  /// that starts in this page's morning pulls its top up to an hour before.
  ///
  /// At least `reach` above sunrise, so a short summer night, or the first
  /// one after polar night with no night before to halve, still leaves room,
  /// but never above the last sunset, past which it's the day before. A
  /// midnight page's window is its timeline.
  public func window(
    next: Day, _ coordinates: HorizonCoordinates, eventStarts: (DateInterval) -> [Date]
  ) -> DateInterval {
    let timeline = timeline(next: next, coordinates, eventStarts: eventStarts)
    guard case .sun(let cycle) = self else { return timeline }
    var start = min(morning(coordinates).start, cycle.sunrise.addingTimeInterval(-Self.reach))
    if let previous = SunCycle.on(cycle.date.adding(days: -1), coordinates), previous.sunset < cycle.sunrise {
      start = max(start, previous.sunset)
    }
    return DateInterval(start: min(start, timeline.start), end: timeline.end)
  }

  /// The date of the page whose `timeline` shows `instant`: the page of its
  /// sun cycle, or the next one once the next one's top has passed, so the
  /// calendar turns over an hour before sunrise, or earlier for an early
  /// event.
  public static func date(
    onTimelineAt instant: Date, _ coordinates: HorizonCoordinates, calendar: Calendar,
    eventStarts: (DateInterval) -> [Date]
  ) -> CalendarDate {
    let date = date(containing: instant, coordinates, calendar: calendar)
    let next = Day.on(date.adding(days: 1), coordinates, calendar: calendar)
    // The next top is never earlier than this, so until then there's no
    // need to ask about events.
    guard instant >= next.morning(coordinates).start.addingTimeInterval(-lead) else { return date }
    return instant >= next.top(coordinates, eventStarts: eventStarts) ? next.date : date
  }
}
