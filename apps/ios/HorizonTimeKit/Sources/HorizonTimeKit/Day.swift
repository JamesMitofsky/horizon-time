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
  /// Where this page's timeline begins: the middle of the night before,
  /// where Horizon Time stops counting from the last sunset and starts
  /// counting down to this sunrise (`tilrise`). So the page opens in the
  /// dark, past the evening's twilight and before the morning's, and a 6:30
  /// train before an 8:10 winter sunrise is on the day it's part of, while a
  /// 23:00 film stays at the end of the day before.
  ///
  /// Without a night before to halve (just after polar night or midnight
  /// sun), it's the date's mean solar midnight, which the middle of a night
  /// stays near. A midnight page begins at midnight.
  public func top(_ coordinates: HorizonCoordinates) -> Date {
    guard case .sun(let cycle) = self else { return interval.start }
    guard let previous = SunCycle.on(cycle.date.adding(days: -1), coordinates),
      previous.sunset < cycle.sunrise
    else { return cycle.date.solarMidnight(longitude: coordinates.longitude) }
    return previous.sunset.addingTimeInterval(cycle.sunrise.timeIntervalSince(previous.sunset) / 2)
  }

  /// The span this page's timeline shows: from its `top` down to the next
  /// page's, so consecutive pages meet without overlapping and every instant
  /// is on exactly one of them. A sun day therefore runs about 24 hours,
  /// from the middle of one night to the middle of the next, and never
  /// reaches the next morning's twilight.
  ///
  /// Where the next page's top doesn't come after this one's, which only a
  /// switch between sun days and midnight days in a zone far from its solar
  /// time could bring about, this page runs to its own end instead.
  public func timeline(next: Day, _ coordinates: HorizonCoordinates) -> DateInterval {
    let top = top(coordinates)
    let bottom = next.top(coordinates)
    return DateInterval(start: top, end: bottom > top ? bottom : interval.end)
  }

  /// The date of the page whose `timeline` shows `instant`: the page of its
  /// sun cycle, or the next one once the next one's top has passed, so the
  /// calendar turns over in the middle of the night.
  public static func date(
    onTimelineAt instant: Date, _ coordinates: HorizonCoordinates, calendar: Calendar
  ) -> CalendarDate {
    let date = date(containing: instant, coordinates, calendar: calendar)
    // Off the sun's cycles, a local date can begin before the solar midnight
    // a sun day after it opens at.
    if instant < Day.on(date, coordinates, calendar: calendar).top(coordinates) {
      return date.adding(days: -1)
    }
    let next = Day.on(date.adding(days: 1), coordinates, calendar: calendar)
    return instant >= next.top(coordinates) ? next.date : date
  }
}

// MARK: - The frame every page shares

extension CalendarDate {
  /// Mean solar midnight at `longitude` as this date begins, the midnight
  /// whose noon `SunCycle.on` asks about. Consecutive dates' are exactly a day
  /// apart, whatever the zone and its daylight saving.
  public func solarMidnight(longitude: Double) -> Date {
    Date(timeIntervalSince1970: Double(civilDays) * 86_400 - longitude / 15 * 3600)
  }
}

/// What holds still from one page to the next as the days page past: each
/// page's frame is laid at the same offset from its `anchor`.
public enum DayAlignment: String, CaseIterable, Sendable {
  /// Each page's frame is a day on from the one before's, so an instant and
  /// the one a day later sit at the same height, and sunrise and sunset
  /// move.
  case utc
  /// Each page's frame is as far from its own sunrise, so sunrise and the
  /// readings counted from it hold still, and the clock and sunset move.
  case horizonTime

  /// Where the app keeps the person's choice.
  public static let defaultsKey = "dayAlignment"

  /// What `day`'s frame is laid out from.
  ///
  /// Aligned by Horizon Time, a midnight page has no sunrise, so it takes
  /// six in the morning of solar time, where the sun rises at the
  /// equinoxes: halfway between the solar midnight and noon that the
  /// sunrises either side of polar night and midnight sun close in on.
  public func anchor(of day: Day, _ coordinates: HorizonCoordinates) -> Date {
    let midnight = day.date.solarMidnight(longitude: coordinates.longitude)
    switch (self, day) {
    case (.utc, _): return midnight
    case (.horizonTime, .sun(let cycle)): return cycle.sunrise
    case (.horizonTime, .midnight): return midnight.addingTimeInterval(6 * 3600)
    }
  }
}

/// The stretch of time every page lays its timeline over: the same offset
/// from each page's anchor (`DayAlignment.anchor`) and the same length. So
/// whatever the alignment holds still sits at the same height on every
/// page, and the pages share one height.
///
/// Within the frame, a page's `timeline` is its own, and the time either
/// side belongs to the pages before and after.
public struct DayFrame: Hashable, Sendable {
  public let alignment: DayAlignment
  /// From a page's anchor to the top of its frame: negative where the
  /// frame begins before it.
  public let start: TimeInterval
  public let duration: TimeInterval

  public init(alignment: DayAlignment, start: TimeInterval, duration: TimeInterval) {
    self.alignment = alignment
    self.start = start
    self.duration = duration
  }

  /// The frame of `day`'s page.
  public func interval(of day: Day, _ coordinates: HorizonCoordinates) -> DateInterval {
    DateInterval(start: alignment.anchor(of: day, coordinates).addingTimeInterval(start), duration: duration)
  }

  /// How far out the frame's ends are rounded.
  static let step: TimeInterval = 15 * 60

  /// The least frame, to quarter hours from the anchor, that holds every
  /// page's `timeline` through the year around `date`.
  ///
  /// Aligned by UTC, a sun day's top is the middle of a night, which keeps
  /// within half an hour or so of solar midnight all year, so the frame is
  /// little more than a day, and what it shows of the pages either side is
  /// night. A midnight page goes by the clock instead, and a frame holding
  /// those too is longer by however far the zone is from solar time.
  ///
  /// Aligned by Horizon Time, the top sits further above sunrise in winter
  /// than in summer, by however far sunrise moves through the year, so the
  /// frame is longer by that much: a few hours at mid-latitudes, and up to
  /// half a day near the poles. What it shows of the pages either side can
  /// then reach into their twilight.
  ///
  /// A year of pages covers every season. Further away the sun keeps the
  /// same times to within a minute, which rounding out to the quarter hour
  /// leaves room for.
  public static func around(
    _ date: CalendarDate, _ coordinates: HorizonCoordinates, calendar: Calendar,
    alignment: DayAlignment
  ) -> DayFrame {
    var low = TimeInterval.infinity
    var high = -TimeInterval.infinity
    for offset in -183...183 {
      let page = date.adding(days: offset)
      let day = Day.on(page, coordinates, calendar: calendar)
      let next = Day.on(page.adding(days: 1), coordinates, calendar: calendar)
      let timeline = day.timeline(next: next, coordinates)
      let anchor = alignment.anchor(of: day, coordinates)
      low = min(low, timeline.start.timeIntervalSince(anchor))
      high = max(high, timeline.end.timeIntervalSince(anchor))
    }
    let start = (low / step).rounded(.down) * step
    let end = (high / step).rounded(.up) * step
    return DayFrame(alignment: alignment, start: start, duration: end - start)
  }
}
