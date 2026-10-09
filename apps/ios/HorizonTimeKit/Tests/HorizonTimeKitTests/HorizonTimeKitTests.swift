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
