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

  private func at(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }

  /// The same elevations as suncalc 2.0.2's `getPosition(…).altitude`, which
  /// the site's sky reads; these were taken from it under Node.
  func testElevationMatchesSuncalc() {
    let cases: [(Double, HorizonCoordinates, Double)] = [
      (1_791_600_000_000, lyon, -32.582354158967625),
      (1_791_600_000_000, tromso, -15.128671044526216),
      (1_791_600_000_000, sydney, 59.654341965659206),
      (1_791_633_600_000, lyon, 37.01068190013788),
      (1_791_633_600_000, tromso, 12.165628150158785),
      (1_791_633_600_000, sydney, -42.23568294044821),
      (1_767_225_600_000, tromso, -41.64587289795295),
    ]
    for (ms, place, want) in cases {
      XCTAssertEqual(Daylight.elevation(at: at(ms), place), want, accuracy: 1e-9, "\(place) at \(ms)")
    }
  }

  /// Sunrise is taken with the sun's centre 0.833° below the horizon, where
  /// refraction lifts it to about -0.35°.
  func testElevationAtSunriseIsTheApparentCrossing() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 10), lyon))
    XCTAssertEqual(Daylight.elevation(at: cycle.sunrise, lyon), -0.349, accuracy: 0.01)
    XCTAssertEqual(Daylight.elevation(at: cycle.sunset, lyon), -0.349, accuracy: 0.01)
  }

  /// Night an hour before sunrise, day an hour after, and a steady climb
  /// between rather than a step at the crossing; the reverse around sunset.
  func testLevelBlendsThroughDawnAndDusk() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 10), lyon))
    for (crossing, rising) in [(cycle.sunrise, true), (cycle.sunset, false)] {
      let levels = stride(from: -60.0, through: 60, by: 1).map {
        Daylight.level(at: crossing.addingTimeInterval($0 * 60), lyon)
      }
      XCTAssertEqual(levels.first, rising ? 0 : 1)
      XCTAssertEqual(levels.last, rising ? 1 : 0)
      for (a, b) in zip(levels, levels.dropFirst()) {
        XCTAssertTrue(rising ? a <= b : a >= b)
        // A minute's change is never the whole of it.
        XCTAssertLessThan(abs(b - a), 0.1)
      }
      let atCrossing = Daylight.level(at: crossing, lyon)
      XCTAssertGreaterThan(atCrossing, 0.2)
      XCTAssertLessThan(atCrossing, 0.8)
    }
  }

  /// Where the sun stays near the horizon, it's never quite night or quite
  /// day: polar night's noon is twilight, and the midnight sun's midnight
  /// is short of full day.
  func testPolarTwilightIsPartway() {
    let polarNoon = Daylight.level(at: ISO8601DateFormatter().date(from: "2026-12-21T10:45:00Z")!, tromso)
    XCTAssertGreaterThan(polarNoon, 0)
    XCTAssertLessThan(polarNoon, 1)
    let midnightSun = Daylight.level(at: ISO8601DateFormatter().date(from: "2026-06-21T22:45:00Z")!, tromso)
    XCTAssertGreaterThan(midnightSun, 0.5)
    XCTAssertLessThan(midnightSun, 1)
  }

  /// The samples span the interval end to end, and joined with straight
  /// lines they give every five-minute level, though the flat stretches of
  /// day and night are left to their ends.
  func testSamplesTraceTheLevelWithoutTheFlatStretches() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 10, day: 10), lyon))
    let span = DateInterval(
      start: cycle.sunrise.addingTimeInterval(-3600), end: cycle.nextSunrise.addingTimeInterval(-3600))
    let samples = Daylight.samples(over: span, lyon)
    XCTAssertEqual(samples.first?.instant, span.start)
    XCTAssertEqual(samples.last?.instant, span.end)
    XCTAssertEqual(samples, samples.sorted { $0.instant < $1.instant })
    // About an hour of each twilight, at one sample per five minutes.
    XCTAssertLessThan(samples.count, 50)

    for instant in stride(from: 0, to: span.duration, by: 5 * 60).map(span.start.addingTimeInterval) {
      let next = try XCTUnwrap(samples.firstIndex { $0.instant >= instant })
      let b = samples[next]
      let a = next > 0 ? samples[next - 1] : b
      let t = b.instant == a.instant ? 0 : instant.timeIntervalSince(a.instant) / b.instant.timeIntervalSince(a.instant)
      XCTAssertEqual(a.level + t * (b.level - a.level), Daylight.level(at: instant, lyon), accuracy: 1e-12)
    }
  }

  func testSamplesOfAnEmptyIntervalAreItsOneInstant() {
    let instant = Date(timeIntervalSince1970: 1_791_600_000)
    let samples = Daylight.samples(over: DateInterval(start: instant, duration: 0), lyon)
    XCTAssertEqual(samples.map(\.instant), [instant])
  }
}
