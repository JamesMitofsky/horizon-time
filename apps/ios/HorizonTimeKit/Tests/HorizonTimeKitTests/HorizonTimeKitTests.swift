import Foundation
import XCTest

@testable import HorizonTimeKit

final class HorizonTimeTests: XCTestCase {
  private let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)
  private let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)

  /// A crossing reads as 0:00 past it, not as a countdown to the next one.
  func testCrossingReadsAsElapsedZero() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 9), lyon))
    let atSunrise = try XCTUnwrap(HorizonTime.at(cycle.sunrise, lyon))
    XCTAssertEqual(atSunrise.label, .pastrise)
    XCTAssertEqual(atSunrise.text, "0:00 pastrise")
    let atSunset = try XCTUnwrap(HorizonTime.at(cycle.sunset, lyon))
    XCTAssertEqual(atSunset.label, .pastset)
    XCTAssertEqual(atSunset.seconds, 0)
  }

  /// Every gutter mark is what a reading at that instant would say.
  func testHourMarksAgreeWithReadings() throws {
    for place in [lyon, HorizonCoordinates(latitude: -33.8688, longitude: 151.2093)] {
      for month in 1...12 {
        let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: month, day: 1), place))
        let marks = cycle.hourMarks
        XCTAssertFalse(marks.isEmpty)
        XCTAssertEqual(marks, marks.sorted { $0.instant < $1.instant })
        for mark in marks {
          XCTAssertTrue(cycle.interval.contains(mark.instant))
          let reading = try XCTUnwrap(HorizonTime.at(mark.instant, place))
          XCTAssertEqual(reading.label, mark.label, "\(mark)")
          XCTAssertEqual(reading.seconds, mark.hours * 3600, "\(mark)")
        }
        // Each label appears, in the cycle's order.
        var order: [HorizonLabel] = []
        for mark in marks where order.last != mark.label { order.append(mark.label) }
        XCTAssertEqual(order, HorizonLabel.allCases)
      }
    }
  }

  func testMiddayIsWhereTheReadingSwitchesToTilset() throws {
    for month in 1...12 {
      let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: month, day: 1), lyon))
      let before = try XCTUnwrap(HorizonTime.at(cycle.midday.addingTimeInterval(-1), lyon))
      let after = try XCTUnwrap(HorizonTime.at(cycle.midday.addingTimeInterval(1), lyon))
      XCTAssertEqual(before.label, .pastrise)
      XCTAssertEqual(after.label, .tilset)
    }
  }

  func testContainingFindsTheCycleBracketingAnInstant() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 9), lyon))
    // Just before the next sunrise is still this cycle's night...
    let lateNight = cycle.nextSunrise.addingTimeInterval(-60)
    XCTAssertEqual(SunCycle.containing(lateNight, lyon), cycle)
    // ...and the next sunrise starts the next one.
    XCTAssertEqual(
      SunCycle.containing(cycle.nextSunrise, lyon)?.date,
      CalendarDate(year: 2026, month: 10, day: 10))
    XCTAssertEqual(SunCycle.containing(cycle.sunrise, lyon), cycle)
  }

  func testPolarNightHasNoCycle() {
    XCTAssertNil(SunCycle.on(CalendarDate(year: 2026, month: 12, day: 21), tromso))
    XCTAssertNil(HorizonTime.at(Date(timeIntervalSince1970: 1_798_200_000), tromso))
    XCTAssertNil(HorizonTime.flipside(at: Date(timeIntervalSince1970: 1_798_200_000), tromso))
  }

  /// `5:18 pastset` has `tilrise` for its flipside, counted to the night's
  /// other end, so the two run to the whole night.
  func testFlipsideCountsToTheOtherEndOfThePhase() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 9), lyon))
    let moment = cycle.sunset.addingTimeInterval(5 * 3600 + 18 * 60 + 0.5)
    let reading = try XCTUnwrap(HorizonTime.at(moment, lyon))
    let flipside = try XCTUnwrap(HorizonTime.flipside(at: moment, lyon))
    XCTAssertEqual(reading.text, "5:18 pastset")
    XCTAssertEqual(flipside.label, .tilrise)
    XCTAssertEqual(flipside.direction, .countdown)
    XCTAssertEqual(flipside.crossingKind, .sunrise)
    XCTAssertEqual(flipside.crossing, cycle.nextSunrise)
    let untilSunrise = Int(cycle.nextSunrise.timeIntervalSince(moment).rounded(.down))
    XCTAssertEqual(flipside.seconds, untilSunrise)
    let minutes = untilSunrise / 60 % 60
    XCTAssertEqual(flipside.display, "\(untilSunrise / 3600):\(minutes < 10 ? "0" : "")\(minutes)")
  }

  /// Through both phases all year, the flipside is the other crossing of the
  /// reading's phase, counted the other way, and the two add up to the phase.
  func testFlipsideIsTheOtherHalfOfThePair() throws {
    for month in 1...12 {
      let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: month, day: 1), lyon))
      for (start, end) in [(cycle.sunrise, cycle.sunset), (cycle.sunset, cycle.nextSunrise)] {
        let length = end.timeIntervalSince(start)
        for fraction in stride(from: 0.0, to: 1.0, by: 1.0 / 16) {
          let moment = start.addingTimeInterval(fraction * length + 0.5)
          let reading = try XCTUnwrap(HorizonTime.at(moment, lyon))
          let flipside = try XCTUnwrap(HorizonTime.flipside(at: moment, lyon))
          XCTAssertNotEqual(flipside.direction, reading.direction, "\(moment)")
          XCTAssertNotEqual(flipside.crossingKind, reading.crossingKind, "\(moment)")
          XCTAssertEqual(reading.crossing, reading.direction == .elapsed ? start : end, "\(moment)")
          XCTAssertEqual(flipside.crossing, reading.direction == .elapsed ? end : start, "\(moment)")
          // Each floors its own seconds, so together they can fall one short.
          let whole = Int(length.rounded(.down))
          XCTAssertTrue(
            (whole - 1...whole).contains(reading.seconds + flipside.seconds),
            "\(reading.text) + \(flipside.text) at \(moment) is not \(whole)s")
        }
      }
    }
  }

  /// Both readings hold their text up to `changesAt` and change there: on
  /// their own minute ticks, past the phase's midpoint, and at the crossings.
  func testBothReadingsChangeExactlyAtChangesAt() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 9), lyon))
    let length = cycle.nextSunrise.timeIntervalSince(cycle.sunrise)
    var moments: [Date] = []
    for fraction in stride(from: 0.0, to: 1.0, by: 1.0 / 32) {
      for offset in [0.0, 0.5, 17.3, 59.999] {
        moments.append(cycle.sunrise.addingTimeInterval(fraction * length + offset))
      }
    }
    // The midpoints themselves, where ties are decided, and just before.
    for (start, end) in [(cycle.sunrise, cycle.sunset), (cycle.sunset, cycle.nextSunrise)] {
      let midpoint = start.addingTimeInterval(end.timeIntervalSince(start) / 2)
      moments += [midpoint, midpoint.addingTimeInterval(-0.001), midpoint.addingTimeInterval(-10)]
    }
    // Whole minutes before each crossing, where a count down leaves a minute
    // at the same instant the flipside's count up reaches one, and the last
    // millisecond before, where only the crossing itself changes either.
    for crossing in [cycle.sunset, cycle.nextSunrise] {
      moments += [crossing.addingTimeInterval(-120), crossing.addingTimeInterval(-0.001)]
    }

    let readers: [(Date, HorizonCoordinates) -> HorizonTime?] = [
      HorizonTime.at(_:_:), HorizonTime.flipside(at:_:),
    ]
    for moment in moments {
      for read in readers {
        let now = try XCTUnwrap(read(moment, lyon))
        XCTAssertGreaterThan(now.changesAt, moment)
        let held = try XCTUnwrap(read(now.changesAt.addingTimeInterval(-0.001), lyon))
        XCTAssertEqual(held.text, now.text, "\(moment)")
        let then = try XCTUnwrap(read(now.changesAt, lyon))
        XCTAssertNotEqual(then.text, now.text, "\(moment)")
      }
    }
  }
}

final class CalendarDateTests: XCTestCase {
  /// Agrees with Foundation's Gregorian calendar across centuries and leap
  /// days, both ways, from 1600 on. Earlier than that the two part ways on
  /// purpose: Foundation switches to the Julian calendar before October 1582,
  /// while `CalendarDate`, like JavaScript's `Date.UTC`, stays Gregorian.
  func testCivilDaysMatchesFoundation() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    let epoch = Date(timeIntervalSince1970: 0)
    for days in stride(from: -135_140, through: 200_000, by: 997) {
      let date = calendar.date(byAdding: .day, value: days, to: epoch)!
      let parts = calendar.dateComponents([.year, .month, .day], from: date)
      let civil = CalendarDate(year: parts.year!, month: parts.month!, day: parts.day!)
      XCTAssertEqual(civil.civilDays, days)
      XCTAssertEqual(CalendarDate(civilDays: days), civil)
    }
  }

  /// Before 1582 the count stays proleptic Gregorian. Values from JavaScript:
  /// `Date.UTC`'s millisecond count over 86,400,000.
  func testCivilDaysIsProlepticGregorianLikeJavaScript() {
    let cases: [(CalendarDate, Int)] = [
      (CalendarDate(year: 1000, month: 1, day: 1), -354_285),
      (CalendarDate(year: 1490, month: 8, day: 21), -175_084),
      (CalendarDate(year: 1582, month: 10, day: 4), -141_438),
      (CalendarDate(year: 1600, month: 1, day: 1), -135_140),
    ]
    for (date, days) in cases {
      XCTAssertEqual(date.civilDays, days, "\(date)")
      XCTAssertEqual(CalendarDate(civilDays: days), date)
    }
  }

  func testAddingDaysCrossesMonthsAndLeapDays() {
    XCTAssertEqual(
      CalendarDate(year: 2028, month: 2, day: 28).adding(days: 1),
      CalendarDate(year: 2028, month: 2, day: 29))
    XCTAssertEqual(
      CalendarDate(year: 2026, month: 12, day: 31).adding(days: 1),
      CalendarDate(year: 2027, month: 1, day: 1))
    XCTAssertEqual(
      CalendarDate(year: 2026, month: 3, day: 1).adding(days: -1),
      CalendarDate(year: 2026, month: 2, day: 28))
  }

  /// Agrees with Foundation's Gregorian calendar, before 1970 as well as
  /// after it, where the count of days is negative.
  func testWeekdayMatchesFoundation() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    let epoch = Date(timeIntervalSince1970: 0)
    for days in stride(from: -40_000, through: 40_000, by: 37) {
      let date = calendar.date(byAdding: .day, value: days, to: epoch)!
      XCTAssertEqual(CalendarDate(civilDays: days).weekday, calendar.component(.weekday, from: date), "\(days)")
    }
  }

  /// Weeks begin on the first weekday asked for, the week a first weekday
  /// begins is its own, and the week can begin in the year before.
  func testStartOfWeek() {
    // A Monday and a Sunday.
    let monday = CalendarDate(year: 2026, month: 10, day: 12)
    let sunday = CalendarDate(year: 2026, month: 10, day: 11)
    XCTAssertEqual(monday.weekday, 2)
    XCTAssertEqual(sunday.weekday, 1)
    for offset in 0..<7 {
      XCTAssertEqual(monday.adding(days: offset).startOfWeek(firstWeekday: 2), monday)
      XCTAssertEqual(sunday.adding(days: offset).startOfWeek(firstWeekday: 1), sunday)
    }
    XCTAssertEqual(sunday.startOfWeek(firstWeekday: 2), monday.adding(days: -7))
    // Friday 2027-01-01 is in the week that began on Monday 2026-12-28, or
    // on Saturday 2026-12-26 where weeks begin on Saturdays.
    let newYear = CalendarDate(year: 2027, month: 1, day: 1)
    XCTAssertEqual(newYear.startOfWeek(firstWeekday: 2), CalendarDate(year: 2026, month: 12, day: 28))
    XCTAssertEqual(newYear.startOfWeek(firstWeekday: 7), CalendarDate(year: 2026, month: 12, day: 26))
    XCTAssertEqual(newYear.startOfWeek(firstWeekday: 6), newYear)
  }

  func testDaysSince() {
    let date = CalendarDate(year: 2026, month: 10, day: 12)
    XCTAssertEqual(date.days(since: date), 0)
    XCTAssertEqual(date.adding(days: 400).days(since: date), 400)
    XCTAssertEqual(date.adding(days: -9).days(since: date), -9)
  }

  func testSolarDateUsesThePlacesOwnLongitude() {
    // 2026-10-09T20:00Z is the 10th in Tokyo's solar time, the 9th in DC's.
    let instant = Date(timeIntervalSince1970: 1_791_576_000)
    XCTAssertEqual(
      CalendarDate.solar(of: instant, longitude: 139.65), CalendarDate(year: 2026, month: 10, day: 10))
    XCTAssertEqual(
      CalendarDate.solar(of: instant, longitude: -77.04), CalendarDate(year: 2026, month: 10, day: 9))
  }
}

final class DayTests: XCTestCase {
  private let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)

  func testFallsBackToMidnightWithoutACycle() throws {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Oslo")!
    let date = CalendarDate(year: 2026, month: 12, day: 21)
    let day = Day.on(date, tromso, calendar: calendar)
    guard case .midnight(let d, let interval) = day else {
      return XCTFail("expected a midnight day, got \(day)")
    }
    XCTAssertEqual(d, date)
    XCTAssertEqual(interval.duration, 86_400)
    XCTAssertEqual(calendar.dateComponents([.hour, .minute], from: interval.start).hour, 0)
    XCTAssertEqual(Day.date(containing: interval.start.addingTimeInterval(3600), tromso, calendar: calendar), date)
  }

  func testIsASunCycleWhereTheSunCrosses() {
    let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)
    let date = CalendarDate(year: 2026, month: 10, day: 9)
    guard case .sun(let cycle) = Day.on(date, lyon, calendar: .init(identifier: .gregorian)) else {
      return XCTFail("expected a sun cycle")
    }
    XCTAssertEqual(cycle.date, date)
  }
}

final class DayTimelineSpanTests: XCTestCase {
  private let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)
  private let sydney = HorizonCoordinates(latitude: -33.8688, longitude: 151.2093)
  private let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)
  private let paris = calendar("Europe/Paris")
  private let oslo = calendar("Europe/Oslo")
  private let october9 = CalendarDate(year: 2026, month: 10, day: 9)
  private let january1 = CalendarDate(year: 2026, month: 1, day: 1)

  private static func calendar(_ zone: String) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: zone)!
    return calendar
  }

  private var places: [(HorizonCoordinates, Calendar)] {
    [(lyon, paris), (sydney, Self.calendar("Australia/Sydney")), (tromso, oslo)]
  }

  private func sun(_ date: CalendarDate, _ coordinates: HorizonCoordinates) throws -> SunCycle {
    try XCTUnwrap(SunCycle.on(date, coordinates))
  }

  private func middle(_ start: Date, _ end: Date) -> Date {
    start.addingTimeInterval(end.timeIntervalSince(start) / 2)
  }

  private func timeline(_ date: CalendarDate, _ place: HorizonCoordinates, _ calendar: Calendar) -> DateInterval {
    Day.on(date, place, calendar: calendar).timeline(
      next: Day.on(date.adding(days: 1), place, calendar: calendar), place)
  }

  func testRunsFromTheMiddleOfOneNightToTheMiddleOfTheNext() throws {
    let before = try sun(october9.adding(days: -1), lyon)
    let cycle = try sun(october9, lyon)
    let span = timeline(october9, lyon, paris)
    XCTAssertEqual(span.start, middle(before.sunset, cycle.sunrise))
    XCTAssertEqual(span.end, middle(cycle.sunset, cycle.nextSunrise))
  }

  /// One cycle's next sunrise is exactly the next cycle's sunrise, so the
  /// marks of the night before, which count down to the former, line up with
  /// a span measured from the latter.
  func testCyclesChainExactly() throws {
    for place in [lyon, sydney] {
      for offset in 0..<366 {
        let date = january1.adding(days: offset)
        XCTAssertEqual(try sun(date, place).nextSunrise, try sun(date.adding(days: 1), place).sunrise, "\(date)")
      }
    }
  }

  /// The day opens where a reading turns from the last sunset to this
  /// sunrise.
  func testTheTopIsWhereReadingsTurnToTilrise() throws {
    let cycle = try sun(october9, lyon)
    let top = Day.on(october9, lyon, calendar: paris).top(lyon)
    XCTAssertEqual(try XCTUnwrap(HorizonTime.at(top.addingTimeInterval(-60), lyon)).label, .pastset)
    let opening = try XCTUnwrap(HorizonTime.at(top.addingTimeInterval(60), lyon))
    XCTAssertEqual(opening.label, .tilrise)
    XCTAssertEqual(opening.crossing, cycle.sunrise)
  }

  /// The first sunrise after polar night has no night before to halve.
  func testWithoutANightBeforeTheTopIsSolarMidnight() {
    let january15 = CalendarDate(year: 2026, month: 1, day: 15)
    XCTAssertNil(SunCycle.on(january15.adding(days: -1), tromso))
    XCTAssertEqual(
      Day.on(january15, tromso, calendar: oslo).top(tromso), january15.solarMidnight(longitude: tromso.longitude))
  }

  func testAMidnightPageOpensAtMidnight() {
    let day = Day.on(CalendarDate(year: 2026, month: 12, day: 21), tromso, calendar: oslo)
    XCTAssertEqual(day.top(tromso), day.interval.start)
  }

  /// Consecutive pages meet exactly, so no instant is on two pages or none,
  /// and a sun day between sun days is a day long, give or take the minutes
  /// the middle of the night moves by. Where the sun stops crossing they may
  /// not meet, but every page still shows something.
  func testPagesMeetThroughTheYear() {
    for (place, calendar) in places {
      var previous: (Day, DateInterval)?
      for offset in 0..<366 {
        let date = january1.adding(days: offset)
        let day = Day.on(date, place, calendar: calendar)
        let span = timeline(date, place, calendar)
        XCTAssertGreaterThan(span.duration, 0, "\(date)")
        if let (before, beforeSpan) = previous, case .sun = before, case .sun = day {
          XCTAssertEqual(beforeSpan.end, span.start, "\(date)")
          XCTAssertEqual(beforeSpan.duration, 86_400, accuracy: 10 * 60, "\(date)")
        }
        previous = (day, span)
      }
    }
  }

  /// Where the sun goes far enough down for night, nothing a page shows,
  /// not even the edge of the frame below its own day, reaches the next
  /// morning's twilight.
  func testNoPageShowsTheNextMorningsTwilight() {
    for (place, calendar) in [(lyon, paris), (sydney, Self.calendar("Australia/Sydney"))] {
      let frame = DayFrame.around(january1.adding(days: 182), place, calendar: calendar, alignment: .utc)
      for offset in 0..<366 {
        let date = january1.adding(days: offset)
        let span = timeline(date, place, calendar)
        let extent = frame.interval(of: Day.on(date, place, calendar: calendar), place)
        // The sun is lowest around the middle of the night, so night at
        // both ends means night all the way between.
        XCTAssertEqual(Daylight.phase(at: span.end, place), .night, "\(date)")
        XCTAssertEqual(Daylight.phase(at: extent.end, place), .night, "\(date)")
      }
    }
  }

  /// Each page's frame is a day on from the one before's and as long, across
  /// the change back from summer time on October 25 too, so a time of day
  /// sits at the same height on every page.
  func testFramesAreADayApart() {
    let frame = DayFrame.around(october9, lyon, calendar: paris, alignment: .utc)
    for offset in 0..<30 {
      let date = october9.adding(days: offset)
      let today = frame.interval(of: Day.on(date, lyon, calendar: paris), lyon)
      let tomorrow = frame.interval(of: Day.on(date.adding(days: 1), lyon, calendar: paris), lyon)
      XCTAssertEqual(tomorrow.start.timeIntervalSince(today.start), 86_400, accuracy: 0.001, "\(date)")
      XCTAssertEqual(tomorrow.duration, today.duration)
    }
    // Quarter hours of solar time.
    XCTAssertEqual(frame.start.truncatingRemainder(dividingBy: 900), 0)
    XCTAssertEqual(frame.duration.truncatingRemainder(dividingBy: 900), 0)
  }

  /// Aligned by Horizon Time, each page's frame is as far from its own
  /// sunrise, so sunrise sits at the same height on every page, across the
  /// change back from summer time on October 25 too, while the frames are
  /// as long as each other.
  func testAlignedByHorizonTimeSunriseHoldsStill() throws {
    let frame = DayFrame.around(october9, lyon, calendar: paris, alignment: .horizonTime)
    for offset in 0..<30 {
      let date = october9.adding(days: offset)
      let extent = frame.interval(of: Day.on(date, lyon, calendar: paris), lyon)
      XCTAssertEqual(try sun(date, lyon).sunrise.timeIntervalSince(extent.start), -frame.start, "\(date)")
      XCTAssertEqual(extent.duration, frame.duration)
    }
    XCTAssertEqual(frame.start.truncatingRemainder(dividingBy: 900), 0)
    XCTAssertEqual(frame.duration.truncatingRemainder(dividingBy: 900), 0)
  }

  /// The frame holds every page's timeline through the year, through polar
  /// night and midnight sun too. Aligned by UTC, where the sun crosses every
  /// day it's little more than a day; aligned by Horizon Time, longer by
  /// however far sunrise moves through the year.
  func testTheFrameHoldsEveryTimelineThroughTheYear() {
    for alignment in DayAlignment.allCases {
      for (place, calendar) in places {
        let frame = DayFrame.around(january1.adding(days: 182), place, calendar: calendar, alignment: alignment)
        if place != tromso {
          XCTAssertLessThanOrEqual(frame.duration, (alignment == .utc ? 25 : 29) * 3600, "\(alignment)")
        }
        for offset in 0..<366 {
          let date = january1.adding(days: offset)
          let span = timeline(date, place, calendar)
          let extent = frame.interval(of: Day.on(date, place, calendar: calendar), place)
          XCTAssertLessThanOrEqual(extent.start, span.start, "\(alignment) \(date)")
          XCTAssertGreaterThanOrEqual(extent.end, span.end, "\(alignment) \(date)")
        }
      }
    }
  }

  func testTheCalendarTurnsOverAtTheNextTop() {
    let top = Day.on(october9.adding(days: 1), lyon, calendar: paris).top(lyon)
    XCTAssertEqual(Day.date(onTimelineAt: top.addingTimeInterval(-60), lyon, calendar: paris), october9)
    XCTAssertEqual(Day.date(onTimelineAt: top, lyon, calendar: paris), october9.adding(days: 1))
  }

  /// The date the calendar shows for an instant is the page whose timeline
  /// holds it, at both ends of every page, wherever pages meet.
  func testTheCalendarAgreesWithTheTimelines() {
    for (place, calendar) in places {
      for offset in 0..<366 {
        let date = january1.adding(days: offset)
        let span = timeline(date, place, calendar)
        let previous = timeline(date.adding(days: -1), place, calendar)
        guard previous.end == span.start else { continue }
        XCTAssertEqual(Day.date(onTimelineAt: span.start, place, calendar: calendar), date, "\(date)")
        XCTAssertEqual(
          Day.date(onTimelineAt: span.end.addingTimeInterval(-1), place, calendar: calendar), date, "\(date)")
      }
    }
  }
}

final class TimelineLayoutTests: XCTestCase {
  private func at(_ hour: Double) -> Date { Date(timeIntervalSince1970: hour * 3600) }

  func testSeparateEventsTakeTheFullWidth() {
    let placed = TimelineLayout.place(
      [.init(id: "a", start: at(1), end: at(2)), .init(id: "b", start: at(2), end: at(3))],
      minimumDuration: 900)
    XCTAssertEqual(placed["a"], .init(column: 0, columns: 1))
    XCTAssertEqual(placed["b"], .init(column: 0, columns: 1))
  }

  func testAChainOfOverlapsSharesColumnsAndReusesFreedOnes() {
    // a overlaps b, b overlaps c, a and c don't: two columns, c reuses a's.
    let placed = TimelineLayout.place(
      [
        .init(id: "a", start: at(1), end: at(2)),
        .init(id: "b", start: at(1.5), end: at(3)),
        .init(id: "c", start: at(2), end: at(4)),
      ], minimumDuration: 900)
    XCTAssertEqual(placed["a"], .init(column: 0, columns: 2))
    XCTAssertEqual(placed["b"], .init(column: 1, columns: 2))
    XCTAssertEqual(placed["c"], .init(column: 0, columns: 2))
  }

  func testZeroLengthEventsStillClaimSpace() {
    let placed = TimelineLayout.place(
      [.init(id: "a", start: at(1), end: at(1)), .init(id: "b", start: at(1.1), end: at(2))],
      minimumDuration: 900)
    XCTAssertEqual(placed["a"]?.columns, 2)
    XCTAssertEqual(placed["b"]?.column, 1)
  }
}

final class HiddenCalendarsTests: XCTestCase {
  private let work = CalendarKey(id: "A1", sourceID: "icloud", title: "Work")

  func testHidesByIdentifierOrByAccountAndTitle() {
    var hidden = HiddenCalendars()
    XCTAssertFalse(hidden.contains(work))
    hidden.setHidden(true, work)
    XCTAssertTrue(hidden.contains(work))
    // The same calendar after a full sync gave it a new identifier.
    XCTAssertTrue(hidden.contains(CalendarKey(id: "B2", sourceID: "icloud", title: "Work")))
    XCTAssertFalse(hidden.contains(CalendarKey(id: "C3", sourceID: "google", title: "Work")))
    hidden.setHidden(false, CalendarKey(id: "B2", sourceID: "icloud", title: "Work"))
    XCTAssertFalse(hidden.contains(work))
  }

  func testPersistsAndFailsOpen() throws {
    let suite = "HiddenCalendarsTests-\(UUID().uuidString)"
    let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }

    XCTAssertEqual(HiddenCalendars.load(from: defaults), HiddenCalendars())
    var hidden = HiddenCalendars()
    hidden.setHidden(true, work)
    hidden.save(to: defaults)
    XCTAssertEqual(HiddenCalendars.load(from: defaults), hidden)

    defaults.set(Data("not json".utf8), forKey: "hiddenCalendars.v1")
    XCTAssertEqual(HiddenCalendars.load(from: defaults), HiddenCalendars())
  }
}

final class DaylightTests: XCTestCase {
  private let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)
  private let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)
  private let sydney = HorizonCoordinates(latitude: -33.8688, longitude: 151.2093)

  private func at(_ ms: Double) -> Date { instant(ms: ms) }

  /// The golden hour's edges and nautical dawn and dusk as suncalc 2.0.2's
  /// `getTimes` gives them, taken from it under Node: nil where it gives an
  /// Invalid Date.
  func testCrossingsMatchSuncalc() {
    let cases: [(Double, HorizonCoordinates, Double, Double?, Double?)] = [
      (1_791_633_600_000, lyon, SunCalc.goldenHourAngle, 1_791_613_834_815, 1_791_649_442_062),
      (1_791_633_600_000, tromso, SunCalc.goldenHourAngle, 1_791_615_839_924, 1_791_640_612_086),
      (1_791_633_600_000, sydney, SunCalc.goldenHourAngle, 1_791_575_631_575, 1_791_617_471_537),
      (1_781_870_400_000, lyon, SunCalc.goldenHourAngle, 1_781_843_793_730, 1_781_894_853_378),
      (1_781_870_400_000, tromso, SunCalc.goldenHourAngle, 1_781_830_609_846, 1_781_901_273_220),
      (1_766_318_400_000, tromso, SunCalc.goldenHourAngle, nil, nil),
      (1_791_633_600_000, lyon, SunCalc.nauticalAngle, 1_791_607_568_396, 1_791_655_698_017),
      (1_791_633_600_000, tromso, SunCalc.nauticalAngle, 1_791_602_645_675, 1_791_653_749_316),
      (1_791_633_600_000, sydney, SunCalc.nauticalAngle, 1_791_570_343_108, 1_791_622_772_107),
      (1_781_870_400_000, lyon, SunCalc.nauticalAngle, 1_781_835_641_429, 1_781_903_008_610),
      (1_781_870_400_000, tromso, SunCalc.nauticalAngle, nil, nil),
      (1_766_318_400_000, tromso, SunCalc.nauticalAngle, 1_766_299_610_348, 1_766_327_871_221),
    ]
    for (ms, place, angle, rise, set) in cases {
      let times = SunCalc.crossings(
        atMs: ms, latitude: place.latitude, longitude: place.longitude, angle: angle)
      XCTAssertEqual(times.rise, rise, "\(place) at \(ms), \(angle)°")
      XCTAssertEqual(times.set, set, "\(place) at \(ms), \(angle)°")
    }
  }

  /// At the crossings the sun's centre is where suncalc took them.
  func testElevationAtTheCrossingsIsTheirAngle() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 10), lyon))
    for crossing in [cycle.sunrise, cycle.sunset] {
      let elevation = SunCalc.altitude(
        atMs: epochMs(crossing), latitude: lyon.latitude, longitude: lyon.longitude)
      XCTAssertEqual(elevation, SunCalc.sunriseAngle, accuracy: 0.001)
    }
  }

  /// Night, twilight from nautical dawn to sunrise, golden hour until the
  /// sun is 6° up, day until it's back down to 6°, golden hour to sunset,
  /// twilight to nautical dusk, and night again, meeting exactly at the
  /// crossings the timeline marks.
  func testZonesRunFromNauticalDawnToNauticalDusk() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 10), lyon))
    let dawn = at(1_791_607_568_396)
    let goldenHourEnd = at(1_791_613_834_815)
    let goldenHour = at(1_791_649_442_062)
    let dusk = at(1_791_655_698_017)
    let span = DateInterval(start: dawn.addingTimeInterval(-3600), end: dusk.addingTimeInterval(3600))
    let zones = Daylight.zones(over: span, lyon)
    XCTAssertEqual(
      zones.map(\.phase), [.night, .twilight, .goldenHour, .day, .goldenHour, .twilight, .night])
    XCTAssertEqual(
      zones.map(\.interval.end).dropLast(),
      [dawn, cycle.sunrise, goldenHourEnd, goldenHour, cycle.sunset, dusk])
    // In Lyon in October, about 40 minutes of golden hour on the daytime
    // side of each crossing and over an hour of twilight on the other.
    for i in [2, 4] {
      XCTAssertEqual(zones[i].interval.duration, 40 * 60, accuracy: 5 * 60)
    }
    for i in [1, 5] {
      XCTAssertGreaterThan(zones[i].interval.duration, 3600)
    }
    assertTiles(zones, span)
  }

  /// Where the sun never sinks to -12°, the night is all twilight; under
  /// polar night, noon is twilight between two nights; under the midnight
  /// sun, midnight is golden hour between two days; and where the sun rises
  /// but never climbs 6°, the day is all golden hour.
  func testZonesAtTheExtremes() throws {
    let whiteNight = DateInterval(start: at(1_781_870_400_000), duration: 86400)
    let midnightSun = Daylight.zones(over: whiteNight, tromso)
    XCTAssertEqual(midnightSun.map(\.phase), [.day, .goldenHour, .day])
    assertTiles(midnightSun, whiteNight)

    let polarNight = DateInterval(start: at(1_766_275_200_000), duration: 86400)
    let zones = Daylight.zones(over: polarNight, tromso)
    XCTAssertEqual(zones.map(\.phase), [.night, .twilight, .night])
    assertTiles(zones, polarNight)

    let lowSun = DateInterval(start: at(1_769_904_000_000), duration: 86400)
    let winter = Daylight.zones(over: lowSun, tromso)
    XCTAssertEqual(winter.map(\.phase), [.night, .twilight, .goldenHour, .twilight, .night])
    // Golden hour runs from the timeline's sunrise to its sunset.
    let lowCycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 2, day: 1), tromso))
    XCTAssertEqual(winter[2].interval.start, lowCycle.sunrise)
    XCTAssertEqual(winter[2].interval.end, lowCycle.sunset)
    assertTiles(winter, lowSun)

    // A late-May night in Tromsø, after the midnight sun has begun to set
    // again: no night, just twilight between sunset and sunrise.
    let summer = DateInterval(start: at(1_779_062_400_000), duration: 86400)
    XCTAssertFalse(Daylight.zones(over: summer, tromso).map(\.phase).contains(.night))
  }

  func testZonesOfAnEmptyIntervalAreNone() {
    let instant = at(1_791_600_000_000)
    XCTAssertEqual(Daylight.zones(over: DateInterval(start: instant, duration: 0), lyon), [])
  }

  /// The zones cover `interval` end to end, each starting where the one
  /// before ends and in a different phase from it.
  private func assertTiles(_ zones: [Daylight.Zone], _ interval: DateInterval, line: UInt = #line) {
    XCTAssertEqual(
      zones.first.map { epochMs($0.interval.start) }, epochMs(interval.start), line: line)
    XCTAssertEqual(zones.last.map { epochMs($0.interval.end) }, epochMs(interval.end), line: line)
    for (a, b) in zip(zones, zones.dropFirst()) {
      XCTAssertEqual(a.interval.end, b.interval.start, line: line)
      XCTAssertNotEqual(a.phase, b.phase, line: line)
    }
  }
}

final class SavedPlaceTests: XCTestCase {
  private let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)

  private func withSuites(_ body: (UserDefaults, UserDefaults) throws -> Void) throws {
    let names = (0..<2).map { "SavedPlaceTests-\($0)-\(UUID().uuidString)" }
    let suites = try names.map { try XCTUnwrap(UserDefaults(suiteName: $0)) }
    defer { for name in names { UserDefaults().removePersistentDomain(forName: name) } }
    try body(suites[0], suites[1])
  }

  func testSavesAndReads() throws {
    try withSuites { shared, _ in
      XCTAssertNil(HorizonCoordinates.saved(in: shared))
      lyon.save(to: shared)
      XCTAssertEqual(HorizonCoordinates.saved(in: shared), lyon)
    }
  }

  /// A place at 0°, 0° is still a place, not the absence of one.
  func testTheOriginIsAPlace() throws {
    try withSuites { shared, _ in
      let origin = HorizonCoordinates(latitude: 0, longitude: 0)
      origin.save(to: shared)
      XCTAssertEqual(HorizonCoordinates.saved(in: shared), origin)
    }
  }

  func testMigratesOnceFromTheAppsOwnDefaults() throws {
    try withSuites { shared, legacy in
      XCTAssertNil(HorizonCoordinates.migrated(to: shared, from: legacy))
      lyon.save(to: legacy)
      XCTAssertEqual(HorizonCoordinates.migrated(to: shared, from: legacy), lyon)
      XCTAssertEqual(HorizonCoordinates.saved(in: shared), lyon)

      // Once the shared defaults hold a place, theirs is the one read.
      let tokyo = HorizonCoordinates(latitude: 35.6762, longitude: 139.6503)
      tokyo.save(to: shared)
      XCTAssertEqual(HorizonCoordinates.migrated(to: shared, from: legacy), tokyo)
    }
  }
}
