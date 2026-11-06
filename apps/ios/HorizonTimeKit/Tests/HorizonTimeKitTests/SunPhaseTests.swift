import Foundation
import XCTest

@testable import HorizonTimeKit

final class SunPhaseTests: XCTestCase {
  private let lyon = HorizonCoordinates(latitude: 45.76, longitude: 4.84)

  /// Daytime runs sunrise to sunset and nighttime sunset to the next
  /// sunrise, and sunset itself starts the night, as `0:00 pastset` does.
  func testPhasesSplitTheCycleAtSunset() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 6, day: 21), lyon))
    let day = SunPhase(cycle, at: cycle.midday)
    XCTAssertTrue(day.isDaytime)
    XCTAssertEqual(day.start, cycle.sunrise)
    XCTAssertEqual(day.end, cycle.sunset)
    XCTAssertEqual(day.endCrossing, .sunset)

    let night = SunPhase(cycle, at: cycle.sunset)
    XCTAssertFalse(night.isDaytime)
    XCTAssertEqual(night.start, cycle.sunset)
    XCTAssertEqual(night.end, cycle.nextSunrise)
    XCTAssertEqual(night.startCrossing, .sunset)
    XCTAssertEqual(night.endCrossing, .sunrise)
  }

  /// The ring starts empty at each crossing, is half full where the reading
  /// turns from counting up to counting down, and never leaves 0–1.
  func testProgressRunsFromEmptyToFull() throws {
    let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: 12, day: 21), lyon))
    let day = SunPhase(cycle, at: cycle.sunrise)
    XCTAssertEqual(day.progress(at: cycle.sunrise), 0)
    XCTAssertEqual(day.progress(at: cycle.midday), 0.5, accuracy: 1e-9)
    XCTAssertEqual(day.progress(at: cycle.sunset), 1)
    XCTAssertEqual(day.progress(at: cycle.sunrise.addingTimeInterval(-60)), 0)
    XCTAssertEqual(day.progress(at: cycle.sunset.addingTimeInterval(60)), 1)
  }

  func testContainingAgreesWithTheReading() throws {
    for month in 1...12 {
      let cycle = try XCTUnwrap(SunCycle.on(CalendarDate(year: 2026, month: month, day: 10), lyon))
      for instant in stride(
        from: cycle.sunrise.timeIntervalSince1970, to: cycle.nextSunrise.timeIntervalSince1970,
        by: 37 * 60)
      {
        let date = Date(timeIntervalSince1970: instant)
        let phase = try XCTUnwrap(SunPhase.containing(date, lyon))
        let reading = try XCTUnwrap(HorizonTime.at(date, lyon))
        // The reading names the phase's own crossing on each side of its
        // middle: the one just passed, then the one to come.
        let expected = phase.progress(at: date) <= 0.5 ? phase.startCrossing : phase.endCrossing
        XCTAssertEqual(reading.crossingKind, expected, "\(date)")
      }
    }
  }

  func testNoPhaseInPolarNight() {
    let tromso = HorizonCoordinates(latitude: 69.6492, longitude: 18.9553)
    let midwinter = Date(timeIntervalSince1970: 1_797_854_400)  // 2026-12-21T12:00Z
    XCTAssertNil(SunPhase.containing(midwinter, tromso))
  }
}
