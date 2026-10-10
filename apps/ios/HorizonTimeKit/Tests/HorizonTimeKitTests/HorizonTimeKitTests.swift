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
  private let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)
  private let paris: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Paris")!
    return calendar
  }()
  private let october9 = CalendarDate(year: 2026, month: 10, day: 9)

  private func noEvents(_: DateInterval) -> [Date] { [] }

  /// Every start it's given, whatever the interval asked about, which the
  /// span is expected to narrow down itself.
  private func events(_ starts: [Date]) -> (DateInterval) -> [Date] { { _ in starts } }

  private func sun(_ date: CalendarDate, _ coordinates: HorizonCoordinates) throws -> SunCycle {
    try XCTUnwrap(SunCycle.on(date, coordinates))
  }

  func testOpensAnHourBeforeSunriseAndEndsWhereTheNextPageOpens() throws {
    let day = Day.on(october9, lyon, calendar: paris)
    let next = Day.on(october9.adding(days: 1), lyon, calendar: paris)
    let span = day.timeline(next: next, lyon, eventStarts: noEvents)
    let cycle = try sun(october9, lyon)
    XCTAssertEqual(span.start, cycle.sunrise.addingTimeInterval(-3600))
    XCTAssertEqual(span.end, cycle.nextSunrise.addingTimeInterval(-3600))
  }

  /// One cycle's next sunrise is exactly the next cycle's sunrise, so the
  /// marks of the night before, which count down to the former, line up with
  /// a span measured from the latter.
  func testCyclesChainExactly() throws {
    let sydney = HorizonCoordinates(latitude: -33.8688, longitude: 151.2093)
    for place in [lyon, sydney] {
      for offset in 0..<366 {
        let date = CalendarDate(year: 2026, month: 1, day: 1).adding(days: offset)
        XCTAssertEqual(try sun(date, place).nextSunrise, try sun(date.adding(days: 1), place).sunrise, "\(date)")
      }
    }
  }

  func testAnEarlyEventPullsTheTopUpAndEndsTheDayBeforeThere() throws {
    let cycle = try sun(october9, lyon)
    let early = cycle.sunrise.addingTimeInterval(-2 * 3600)
    let day = Day.on(october9, lyon, calendar: paris)
    XCTAssertEqual(day.top(lyon, eventStarts: events([early])), early.addingTimeInterval(-3600))

    let before = Day.on(october9.adding(days: -1), lyon, calendar: paris)
    XCTAssertEqual(
      before.timeline(next: day, lyon, eventStarts: events([early])).end, early.addingTimeInterval(-3600))
  }

  func testAnEventJustBeforeSunriseStillGetsItsHour() throws {
    let cycle = try sun(october9, lyon)
    let early = cycle.sunrise.addingTimeInterval(-15 * 60)
    let day = Day.on(october9, lyon, calendar: paris)
    XCTAssertEqual(day.top(lyon, eventStarts: events([early])), early.addingTimeInterval(-3600))
  }

  func testEventsAfterSunriseOrBeforeTheMiddleOfTheNightLeaveTheTop() throws {
    let cycle = try sun(october9, lyon)
    let day = Day.on(october9, lyon, calendar: paris)
    let morning = day.morning(lyon)
    let lateNight = morning.start.addingTimeInterval(-60)
    let afterSunrise = cycle.sunrise.addingTimeInterval(10 * 60)
    XCTAssertEqual(
      day.top(lyon, eventStarts: events([lateNight, afterSunrise])), cycle.sunrise.addingTimeInterval(-3600))
  }

  /// The morning opens where a reading turns from the last sunset to this
  /// sunrise.
  func testTheMorningIsTheTilriseHalfOfTheNight() throws {
    let cycle = try sun(october9, lyon)
    let morning = Day.on(october9, lyon, calendar: paris).morning(lyon)
    XCTAssertEqual(morning.end, cycle.sunrise)
    XCTAssertEqual(try XCTUnwrap(HorizonTime.at(morning.start.addingTimeInterval(-60), lyon)).label, .pastset)
    let opening = try XCTUnwrap(HorizonTime.at(morning.start.addingTimeInterval(60), lyon))
    XCTAssertEqual(opening.label, .tilrise)
    XCTAssertEqual(opening.crossing, cycle.sunrise)
  }

  func testAMidnightPageOpensAtMidnight() {
    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    let day = Day.on(CalendarDate(year: 2026, month: 12, day: 21), tromso, calendar: oslo)
    let early = day.interval.start.addingTimeInterval(-600)
    XCTAssertEqual(day.top(tromso, eventStarts: events([early])), day.interval.start)
    XCTAssertEqual(day.morning(tromso).duration, 0)
  }

  /// Consecutive pages meet exactly, with early events and without, so no
  /// instant is on two pages or none. Where the sun stops crossing they may
  /// not, but every page still shows something.
  func testPagesMeetThroughTheYear() throws {
    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    let start = CalendarDate(year: 2026, month: 1, day: 1)
    for (place, calendar) in [(lyon, paris), (tromso, oslo)] {
      // An event at 4:00 UTC every other day: before sunrise in Lyon's
      // winter, after it in summer.
      let starts = (0..<370).filter { $0.isMultiple(of: 2) }.map {
        Date(timeIntervalSince1970: Double(start.civilDays + $0) * 86_400 + 4 * 3600)
      }
      for eventStarts in [noEvents, events(starts)] {
        var previous: (Day, DateInterval)?
        for offset in 0..<366 {
          let date = start.adding(days: offset)
          let day = Day.on(date, place, calendar: calendar)
          let span = day.timeline(
            next: Day.on(date.adding(days: 1), place, calendar: calendar), place, eventStarts: eventStarts)
          XCTAssertGreaterThan(span.duration, 0, "\(date)")
          if let (before, beforeSpan) = previous, case .sun = before, case .sun = day {
            XCTAssertEqual(beforeSpan.end, span.start, "\(date)")
          }
          previous = (day, span)
        }
      }
    }
  }

  /// Above the timeline, the window shows the rest of the morning's
  /// half-night, and ends where the timeline does.
  func testTheWindowReachesTheMiddleOfTheNight() throws {
    let day = Day.on(october9, lyon, calendar: paris)
    let next = Day.on(october9.adding(days: 1), lyon, calendar: paris)
    let window = day.window(next: next, lyon, eventStarts: noEvents)
    XCTAssertEqual(window.start, day.morning(lyon).start)
    XCTAssertEqual(window.end, day.timeline(next: next, lyon, eventStarts: noEvents).end)
  }

  /// Where the middle of the night is less than `reach` above sunrise, the
  /// window reaches that far anyway, as long as it's still night.
  func testTheWindowReachesAtLeastFourHoursAboveSunrise() throws {
    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    func window(_ date: CalendarDate) -> DateInterval {
      Day.on(date, tromso, calendar: oslo).window(
        next: Day.on(date.adding(days: 1), tromso, calendar: oslo), tromso, eventStarts: noEvents)
    }

    // A seven-hour night: its middle is three and a half hours up.
    let april20 = CalendarDate(year: 2026, month: 4, day: 20)
    let spring = try sun(april20, tromso)
    XCTAssertGreaterThan(Day.on(april20, tromso, calendar: oslo).morning(tromso).start, spring.sunrise - Day.reach)
    XCTAssertEqual(window(april20).start, spring.sunrise - Day.reach)

    // A three-hour night: only back to its sunset.
    let may12 = CalendarDate(year: 2026, month: 5, day: 12)
    XCTAssertEqual(window(may12).start, try sun(may12.adding(days: -1), tromso).sunset)

    // The first sunrise after polar night, with no night before to measure.
    let january15 = CalendarDate(year: 2026, month: 1, day: 15)
    XCTAssertNil(SunCycle.on(january15.adding(days: -1), tromso))
    XCTAssertEqual(window(january15).start, try sun(january15, tromso).sunrise - Day.reach)
  }

  func testAMidnightPagesWindowIsItsTimeline() {
    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    let date = CalendarDate(year: 2026, month: 12, day: 21)
    let day = Day.on(date, tromso, calendar: oslo)
    let next = Day.on(date.adding(days: 1), tromso, calendar: oslo)
    XCTAssertEqual(
      day.window(next: next, tromso, eventStarts: noEvents), day.timeline(next: next, tromso, eventStarts: noEvents))
  }

  /// The window always holds the timeline, ends with it, and above it
  /// reaches `reach` past sunrise or the last sunset, whichever is nearer,
  /// but never past either the middle of the night or the last sunset.
  func testTheWindowHoldsTheTimelineThroughTheYear() throws {
    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    let start = CalendarDate(year: 2026, month: 1, day: 1)
    for (place, calendar) in [(lyon, paris), (tromso, oslo)] {
      let starts = (0..<370).filter { $0.isMultiple(of: 2) }.map {
        Date(timeIntervalSince1970: Double(start.civilDays + $0) * 86_400 + 4 * 3600)
      }
      for eventStarts in [noEvents, events(starts)] {
        for offset in 0..<366 {
          let date = start.adding(days: offset)
          let day = Day.on(date, place, calendar: calendar)
          let next = Day.on(date.adding(days: 1), place, calendar: calendar)
          let timeline = day.timeline(next: next, place, eventStarts: eventStarts)
          let window = day.window(next: next, place, eventStarts: eventStarts)
          XCTAssertLessThanOrEqual(window.start, timeline.start, "\(date)")
          XCTAssertEqual(window.end, timeline.end, "\(date)")
          guard case .sun(let cycle) = day else { continue }
          let sunset = SunCycle.on(date.adding(days: -1), place)?.sunset
          if let sunset {
            XCTAssertGreaterThanOrEqual(window.start, min(sunset, timeline.start), "\(date)")
          }
          XCTAssertLessThanOrEqual(
            window.start, max(cycle.sunrise - Day.reach, sunset ?? .distantPast), "\(date)")
        }
      }
    }
  }

  /// Each page's frame is a day on from the one before's and as long, across
  /// the change back from summer time on October 25 too, so a time of day
  /// sits at the same height on every page.
  func testFramesAreADayApart() {
    let frame = DayFrame.around(october9, lyon, calendar: paris)
    for offset in 0..<30 {
      let date = october9.adding(days: offset)
      let today = frame.interval(on: date, lyon)
      let tomorrow = frame.interval(on: date.adding(days: 1), lyon)
      XCTAssertEqual(tomorrow.start.timeIntervalSince(today.start), 86_400, accuracy: 0.001, "\(date)")
      XCTAssertEqual(tomorrow.duration, today.duration)
    }
    // Whole hours of solar time.
    XCTAssertEqual(frame.start.truncatingRemainder(dividingBy: 3600), 0)
    XCTAssertEqual(frame.duration.truncatingRemainder(dividingBy: 3600), 0)
  }

  /// The frame holds every page's window through the year, with early events
  /// and without, through polar night and midnight sun too.
  func testTheFrameHoldsEveryWindowThroughTheYear() {
    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    let start = CalendarDate(year: 2026, month: 1, day: 1)
    for (place, calendar) in [(lyon, paris), (tromso, oslo)] {
      let frame = DayFrame.around(start.adding(days: 182), place, calendar: calendar)
      let starts = (0..<370).filter { $0.isMultiple(of: 2) }.map {
        Date(timeIntervalSince1970: Double(start.civilDays + $0) * 86_400 + 4 * 3600)
      }
      for eventStarts in [noEvents, events(starts)] {
        for offset in 0..<366 {
          let date = start.adding(days: offset)
          let day = Day.on(date, place, calendar: calendar)
          let next = Day.on(date.adding(days: 1), place, calendar: calendar)
          let window = day.window(next: next, place, eventStarts: eventStarts)
          let extent = frame.interval(on: date, place)
          XCTAssertLessThanOrEqual(extent.start, window.start, "\(date)")
          XCTAssertGreaterThanOrEqual(extent.end, window.end, "\(date)")
        }
      }
    }
  }

  func testTheCalendarTurnsOverAtTheNextTop() throws {
    let next = try sun(october9.adding(days: 1), lyon)
    func date(at instant: Date, _ eventStarts: (DateInterval) -> [Date]) -> CalendarDate {
      Day.date(onTimelineAt: instant, lyon, calendar: paris, eventStarts: eventStarts)
    }
    XCTAssertEqual(date(at: next.sunrise.addingTimeInterval(-90 * 60), noEvents), october9)
    XCTAssertEqual(date(at: next.sunrise.addingTimeInterval(-30 * 60), noEvents), next.date)

    let early = events([next.sunrise.addingTimeInterval(-3 * 3600)])
    XCTAssertEqual(date(at: next.sunrise.addingTimeInterval(-4.5 * 3600), early), october9)
    XCTAssertEqual(date(at: next.sunrise.addingTimeInterval(-3.5 * 3600), early), next.date)

    // Events are only asked about near the turn.
    let cycle = try sun(october9, lyon)
    let noon = cycle.sunrise.addingTimeInterval(5 * 3600)
    XCTAssertEqual(date(at: noon) { _ in XCTFail("asked about events at noon"); return [] }, october9)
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
