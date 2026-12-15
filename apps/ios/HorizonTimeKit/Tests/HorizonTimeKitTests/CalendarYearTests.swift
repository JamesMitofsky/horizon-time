import Foundation
import XCTest

@testable import HorizonTimeKit

final class CalendarYearTests: XCTestCase {
  private let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)
  private let sydney = HorizonCoordinates(latitude: -33.8688, longitude: 151.2093)
  private let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)
  private let delhi = HorizonCoordinates(latitude: 28.6139, longitude: 77.209)
  private let paris = calendar("Europe/Paris")
  private let oslo = calendar("Europe/Oslo")

  private static func calendar(_ zone: String) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: zone)!
    return calendar
  }

  private func year(
    _ year: Int, _ place: HorizonCoordinates, _ calendar: Calendar
  ) -> CalendarYear {
    let frame = DayFrame.around(
      CalendarDate(year: year, month: 7, day: 1), place, calendar: calendar, alignment: .utc)
    return CalendarYear(year: year, frame: frame, coordinates: place, calendar: calendar)
  }

  func testDaysInYear() {
    XCTAssertEqual(CalendarDate.days(inYear: 2026), 365)
    XCTAssertEqual(CalendarDate.days(inYear: 2028), 366)
    XCTAssertEqual(CalendarDate.days(inYear: 2100), 365)
    XCTAssertEqual(CalendarDate.days(inYear: 2000), 366)
  }

  /// A column for every date from January 1 to December 31, in order, and
  /// each date found at its own.
  func testHasEveryDateOfTheYear() {
    for (number, count) in [(2026, 365), (2028, 366)] {
      let year = year(number, lyon, paris)
      XCTAssertEqual(year.columns.count, count)
      XCTAssertEqual(year.columns.first?.date, CalendarDate(year: number, month: 1, day: 1))
      XCTAssertEqual(year.columns.last?.date, CalendarDate(year: number, month: 12, day: 31))
      for (index, column) in year.columns.enumerated() {
        XCTAssertEqual(year.index(of: column.date), index)
      }
      XCTAssertNil(year.index(of: CalendarDate(year: number - 1, month: 12, day: 31)))
      XCTAssertNil(year.index(of: CalendarDate(year: number + 1, month: 1, day: 1)))
    }
  }

  /// Each column is the day's page as the day and week views lay it out:
  /// its own span, inside the frame, which is a day on from the one
  /// before's, and the spans meet so no instant is in two columns.
  func testColumnsAreTheDaysPages() {
    for (place, calendar) in [(lyon, paris), (sydney, Self.calendar("Australia/Sydney"))] {
      let year = year(2026, place, calendar)
      for (index, column) in year.columns.enumerated() {
        XCTAssertTrue(
          column.extent.start <= column.span.start && column.span.end <= column.extent.end, "\(column.date)")
        XCTAssertEqual(column.zones.first?.interval.start, column.extent.start)
        XCTAssertEqual(column.zones.last?.interval.end, column.extent.end)
        guard index > 0 else { continue }
        let before = year.columns[index - 1]
        XCTAssertEqual(before.span.end, column.span.start, "\(column.date)")
        XCTAssertEqual(column.extent.start.timeIntervalSince(before.extent.start), 86_400, accuracy: 0.001)
      }
    }
  }

  /// An instant is found in the column whose span holds it, and nowhere
  /// outside the year's days.
  func testFindsTheColumnHoldingAnInstant() {
    let year = year(2026, lyon, paris)
    for (index, column) in year.columns.enumerated() {
      XCTAssertEqual(year.index(holding: column.span.start), index)
      XCTAssertEqual(year.index(holding: column.span.end.addingTimeInterval(-1)), index)
    }
    XCTAssertNil(year.index(holding: year.span.start.addingTimeInterval(-1)))
    XCTAssertNil(year.index(holding: year.span.end))
  }

  /// In Lyon the days are shortest at the December solstice and longest at
  /// the June one, and every day has a sunrise and a sunset.
  func testDaylightRunsFromWinterToSummer() throws {
    let year = year(2026, lyon, paris)
    XCTAssertFalse(year.hasMidnightDays)
    let range = try XCTUnwrap(year.daylightRange)
    let june21 = try XCTUnwrap(
      year.columns[try XCTUnwrap(year.index(of: CalendarDate(year: 2026, month: 6, day: 21)))].daylight)
    let december21 = try XCTUnwrap(
      year.columns[try XCTUnwrap(year.index(of: CalendarDate(year: 2026, month: 12, day: 21)))].daylight)
    XCTAssertEqual(range.upperBound, june21, accuracy: 60)
    XCTAssertEqual(range.lowerBound, december21, accuracy: 60)
    XCTAssertGreaterThan(range.upperBound, 15 * 3600)
    XCTAssertLessThan(range.lowerBound, 9 * 3600)
  }

  /// Tromsø's polar night and midnight sun are midnight pages.
  func testPolarDaysAreMidnightPages() {
    let year = year(2026, tromso, oslo)
    XCTAssertTrue(year.hasMidnightDays)
    XCTAssertNotNil(year.daylightRange)
    let december21 = year.columns[year.index(of: CalendarDate(year: 2026, month: 12, day: 21))!]
    XCTAssertNil(december21.crossings)
    XCTAssertNil(december21.daylight)
  }

  /// Every clock hour is a whole hour on the clock, an hour apart from the
  /// next but where the clocks change, and named by the time of day it is
  /// on the column's date.
  func testClockHoursAreTheClocksWholeHours() {
    let year = year(2026, lyon, paris)
    for column in year.columns {
      let hours = column.clockHours
      XCTAssertGreaterThanOrEqual(hours.count, 23, "\(column.date)")
      for hour in hours {
        XCTAssertTrue(column.extent.contains(hour.instant))
        let parts = paris.dateComponents([.year, .month, .day, .hour, .minute, .second], from: hour.instant)
        XCTAssertEqual(parts.minute, 0)
        XCTAssertEqual(parts.second, 0)
        XCTAssertEqual(parts.hour, hour.hour, "\(column.date) \(hour)")
        let local = CalendarDate(year: parts.year!, month: parts.month!, day: parts.day!)
        XCTAssertEqual(
          hour.hoursFromMidnight, local.days(since: column.date) * 24 + hour.hour, "\(column.date) \(hour)")
      }
      XCTAssertEqual(hours, hours.sorted { $0.instant < $1.instant })
      XCTAssertEqual(Set(hours.map(\.hoursFromMidnight)).count, hours.count)
    }
  }

  /// The same hour sits at the same place in each column's frame, but a
  /// change of daylight saving moves it by the hour: in Paris on March 29,
  /// 2026, and back on October 25.
  func testClockHoursStepAtChangesOfDaylightSaving() throws {
    let year = year(2026, lyon, paris)
    func position(_ month: Int, _ day: Int, hour: Int) throws -> TimeInterval {
      let column = year.columns[try XCTUnwrap(year.index(of: CalendarDate(year: 2026, month: month, day: day)))]
      let mark = try XCTUnwrap(column.clockHours.first { $0.hoursFromMidnight == hour })
      return mark.instant.timeIntervalSince(column.extent.start)
    }
    XCTAssertEqual(try position(3, 27, hour: 9), try position(3, 28, hour: 9))
    XCTAssertEqual(try position(3, 28, hour: 9) - (try position(3, 29, hour: 9)), 3600)
    XCTAssertEqual(try position(10, 24, hour: 9) - (try position(10, 25, hour: 9)), -3600)
    // Two in the morning is skipped as the clocks go forward.
    let march29 = year.columns[try XCTUnwrap(year.index(of: CalendarDate(year: 2026, month: 3, day: 29)))]
    XCTAssertNil(march29.clockHours.first { $0.hoursFromMidnight == 2 })
    XCTAssertNotNil(march29.clockHours.first { $0.hoursFromMidnight == 3 })
  }

  /// A zone half an hour off GMT still has whole hours on its clock.
  func testClockHoursInAHalfHourZone() throws {
    let kolkata = Self.calendar("Asia/Kolkata")
    let year = year(2026, delhi, kolkata)
    let column = year.columns[100]
    XCTAssertGreaterThanOrEqual(column.clockHours.count, 23)
    for hour in column.clockHours {
      XCTAssertEqual(kolkata.component(.minute, from: hour.instant), 0)
      XCTAssertEqual(kolkata.component(.hour, from: hour.instant), hour.hour)
    }
  }
}
