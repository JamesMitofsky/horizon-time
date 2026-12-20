import Foundation

// MARK: - Years of dates

extension CalendarDate {
  /// January 1 of `year`.
  public static func firstOfYear(_ year: Int) -> CalendarDate {
    CalendarDate(year: year, month: 1, day: 1)
  }

  /// How many days `year` has: 366 in a leap year, 365 in any other.
  public static func days(inYear year: Int) -> Int {
    firstOfYear(year + 1).days(since: firstOfYear(year))
  }
}

// MARK: - A year of pages

/// A year of the calendar's pages, January 1 to December 31, each laid out
/// as a column over the frame every page shares (`DayFrame`), the way the
/// year view draws them side by side.
///
/// Aligned by UTC, each column's frame is a day on from the one before's,
/// so a time of day sits at the same height in every column and the year's
/// light reads as one shape: the nights drawing in towards midwinter and
/// out towards midsummer, sunrise and sunset curving through the seasons
/// between. The clock's hours run level through it except across a change
/// of daylight saving, where they step by the hour while the sun carries on.
///
/// Everything that needs the sun's maths or the zone's offsets is worked
/// out here, once for the year, so drawing it is arithmetic on positions.
public struct CalendarYear: Sendable {
  /// One of the year's pages, as its column draws it.
  public struct Column: Sendable {
    public let date: CalendarDate
    public let day: Day
    /// The stretch of time the column lays out: the page's frame
    /// (`DayFrame.interval`), which holds its own span and the ends of the
    /// nights either side.
    public let extent: DateInterval
    /// The stretch of time that's this day's own (`Day.timeline`): from
    /// where the one before's ends to where the next one's begins, so each
    /// instant belongs to one column.
    public let span: DateInterval
    /// `extent` cut into its phases of daylight, in order.
    public let zones: [Daylight.Zone]
    /// The whole hours the clock reads within `extent`, in order.
    public let clockHours: [ClockHour]

    /// The day's sunrise and sunset, where the sun crosses the horizon.
    public var crossings: (sunrise: Date, sunset: Date)? {
      guard case .sun(let cycle) = day else { return nil }
      return (cycle.sunrise, cycle.sunset)
    }

    /// How long the sun is up, from sunrise to sunset: nil where it
    /// doesn't cross the horizon.
    public var daylight: TimeInterval? {
      crossings.map { $0.sunset.timeIntervalSince($0.sunrise) }
    }
  }

  /// A whole hour on the clock, in the zone of the calendar the year was
  /// worked out in.
  public struct ClockHour: Hashable, Sendable {
    public let instant: Date
    /// Hours on the clock from the midnight that begins the column's date:
    /// 0 for that midnight, 7 for seven in the morning, negative for the
    /// evening before and 24 on for the morning after. The same count in
    /// two columns is the same time of day, so the year view joins them
    /// into one line.
    public let hoursFromMidnight: Int

    /// The hour of the day, 0 to 23.
    public var hour: Int { (hoursFromMidnight % 24 + 24) % 24 }
  }

  public let year: Int
  /// What the year was worked out for: the frame its columns lay out, the
  /// place, and the zone its clock hours and midnight pages are read in.
  public let frame: DayFrame
  public let coordinates: HorizonCoordinates
  public let timeZone: TimeZone
  /// Every date of the year, in order.
  public let columns: [Column]

  /// `year`'s pages at this place, each laid out over `frame`, with clock
  /// hours and midnight pages read in `calendar`'s zone.
  public init(year: Int, frame: DayFrame, coordinates: HorizonCoordinates, calendar: Calendar) {
    self.year = year
    self.frame = frame
    self.coordinates = coordinates
    timeZone = calendar.timeZone
    let first = CalendarDate.firstOfYear(year)
    let count = CalendarDate.days(inYear: year)
    // One more than the year, since each page's span ends where the next
    // one's begins.
    let days = (0...count).map { Day.on(first.adding(days: $0), coordinates, calendar: calendar) }
    columns = (0..<count).map { offset in
      let day = days[offset]
      let extent = frame.interval(of: day, coordinates)
      return Column(
        date: day.date,
        day: day,
        extent: extent,
        span: day.timeline(next: days[offset + 1], coordinates),
        // Cut as the day and week views cut a page's, so the three agree.
        zones: Daylight.zones(over: extent, coordinates),
        clockHours: Self.clockHours(in: extent, on: day.date, timeZone: calendar.timeZone))
    }
  }

  /// From where the first day's own span begins to where the last day's
  /// ends: every instant that's on one of the year's days.
  public var span: DateInterval {
    DateInterval(start: columns.first!.span.start, end: columns.last!.span.end)
  }

  /// The index of the column whose span holds `instant`, nil where no day
  /// of the year's does.
  public func index(holding instant: Date) -> Int? {
    var low = 0
    var high = columns.count
    // The first column whose span ends after the instant.
    while low < high {
      let middle = (low + high) / 2
      if columns[middle].span.end <= instant { low = middle + 1 } else { high = middle }
    }
    return low < columns.count && columns[low].span.contains(instant) ? low : nil
  }

  /// The index of `date`'s column, nil where it's in another year.
  public func index(of date: CalendarDate) -> Int? {
    let offset = date.days(since: CalendarDate.firstOfYear(year))
    return columns.indices.contains(offset) ? offset : nil
  }

  /// The shortest and longest daylight of the year's days where the sun
  /// crosses the horizon, nil where it crosses on none of them.
  public var daylightRange: ClosedRange<TimeInterval>? {
    let lengths = columns.compactMap(\.daylight)
    guard let shortest = lengths.min(), let longest = lengths.max() else { return nil }
    return shortest...longest
  }

  /// Whether any of the year's days runs midnight to midnight, the sun not
  /// crossing the horizon on it.
  public var hasMidnightDays: Bool {
    columns.contains { if case .midnight = $0.day { true } else { false } }
  }

  /// Every whole hour `timeZone`'s clock reads within `extent`, counted
  /// from the midnight that begins `date` there.
  ///
  /// A whole hour on the clock is an instant whose offset from GMT, added
  /// to it, comes to a whole hour, which holds for zones a half or three
  /// quarters of an hour off GMT too. The frame is about a day, so its
  /// offset changes at most once, and a clock hour in it is an instant at
  /// one of the offsets either end: the one that reads that hour back is
  /// the instant. An hour skipped as the clocks go forward reads back at
  /// neither, so it isn't there, and one the clocks go back through is
  /// there twice, the first of which is kept.
  static func clockHours(in extent: DateInterval, on date: CalendarDate, timeZone: TimeZone) -> [ClockHour] {
    let offsets = [extent.start, extent.end].map { timeZone.secondsFromGMT(for: $0) }
    let start = extent.start.timeIntervalSince1970
    let end = extent.end.timeIntervalSince1970
    // Clock readings, in seconds from 1970's midnight on the clock, that
    // could fall in the frame at either offset.
    let earliest = Int(((start + Double(offsets.min()!)) / 3600).rounded(.up))
    let latest = Int(((end + Double(offsets.max()!)) / 3600).rounded(.down))
    let midnight = date.civilDays * 24
    var hours: [ClockHour] = []
    for reading in stride(from: earliest, through: latest, by: 1) {
      let clock = reading * 3600
      let instant = Set(offsets.map { clock - $0 }).sorted().first { candidate in
        let seconds = Double(candidate)
        return start <= seconds && seconds <= end
          && candidate + timeZone.secondsFromGMT(for: Date(timeIntervalSince1970: seconds)) == clock
      }
      if let instant {
        hours.append(
          ClockHour(
            instant: Date(timeIntervalSince1970: Double(instant)), hoursFromMidnight: reading - midnight))
      }
    }
    return hours
  }
}
