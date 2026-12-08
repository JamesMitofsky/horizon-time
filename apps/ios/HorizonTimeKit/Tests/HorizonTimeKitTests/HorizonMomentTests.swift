import Foundation
import XCTest

@testable import HorizonTimeKit

final class HorizonMomentTests: XCTestCase {
  private let washington = HorizonCoordinates(latitude: 38.9, longitude: -77.04)

  private var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/New_York")!
    return calendar
  }

  /// Every moment that can be entered reads back as itself, both as Horizon
  /// Time and as the page it's on, through a year in several places.
  func testEnteredMomentsReadBack() throws {
    let places = [
      washington,
      HorizonCoordinates(latitude: 51.5, longitude: -0.13),
      HorizonCoordinates(latitude: -33.87, longitude: 151.21),
      HorizonCoordinates(latitude: 64.15, longitude: -21.94),
    ]
    let first = CalendarDate(year: 2026, month: 12, day: 4)
    for place in places {
      for offset in stride(from: 0, to: 366, by: 13) {
        let date = first.adding(days: offset)
        for label in HorizonMoment.pageOrder {
          guard let most = HorizonMoment.greatestMinutes(label, on: date, place) else { continue }
          for minutes in [0, 1, 15, most / 2, most - 1, most] where minutes >= 0 && minutes <= most {
            let moment = HorizonMoment(date: date, label: label, minutes: minutes)
            let instant = try XCTUnwrap(moment.instant(place))
            let reading = try XCTUnwrap(HorizonTime.at(instant, place))
            XCTAssertEqual(reading.text, moment.text, "\(place) \(date)")
            // Iceland's short nights can put a page's edge on another date.
            if place.latitude < 60 {
              XCTAssertEqual(HorizonMoment.of(instant, place, calendar: calendar), moment)
            }
          }
        }
      }
    }
  }

  func testAPageReadsInOrder() throws {
    let date = CalendarDate(year: 2026, month: 12, day: 4)
    let instants = try HorizonMoment.pageOrder.map {
      try XCTUnwrap(HorizonMoment(date: date, label: $0, minutes: 60).instant(washington))
    }
    XCTAssertEqual(instants, instants.sorted())
  }

  func testTheSameReadingMovesWithTheSun() throws {
    var moment = HorizonMoment(
      date: CalendarDate(year: 2026, month: 12, day: 4), label: .pastrise, minutes: 120)
    let december = try XCTUnwrap(moment.instant(washington))
    moment.date = CalendarDate(year: 2027, month: 3, day: 4)
    let march = try XCTUnwrap(moment.instant(washington))
    XCTAssertEqual(HorizonTime.at(march, washington)?.text, "2:00 pastrise")
    let seconds = { (date: Date) in
      self.calendar.dateComponents([.hour, .minute], from: date)
    }
    XCTAssertNotEqual(seconds(december), seconds(march))
  }

  /// A winter day has no 7 hours past sunrise: the count stops at its middle.
  func testMinutesAreBroughtWithinThePage() {
    let moment = HorizonMoment(
      date: CalendarDate(year: 2026, month: 12, day: 21), label: .pastrise, minutes: 7 * 60)
    let clamped = moment.clamped(washington)
    XCTAssertLessThan(clamped.minutes, 5 * 60)
    XCTAssertEqual(clamped.label, .pastrise)
  }

  func testNothingWhereTheSunStaysUp() {
    let svalbard = HorizonCoordinates(latitude: 78.2, longitude: 15.6)
    let date = CalendarDate(year: 2027, month: 6, day: 21)
    XCTAssertNil(HorizonMoment(date: date, label: .pastrise, minutes: 0).instant(svalbard))
    XCTAssertNil(HorizonMoment.greatestMinutes(.tilset, on: date, svalbard))
  }
}
