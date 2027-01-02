import Foundation
import XCTest

@testable import HorizonTimeKit

final class SpokenTimeTests: XCTestCase {
  private let washington = HorizonCoordinates(latitude: 38.9, longitude: -77.04)

  private var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/New_York")!
    calendar.firstWeekday = 1
    return calendar
  }

  private func instant(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
    calendar.date(
      from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
  }

  /// A Saturday morning.
  private var now: Date { instant(2027, 1, 2, 10) }

  /// The reading and the page's date, e.g. `1:00 tilset 2027-1-3`.
  private func placed(_ text: String, now: Date? = nil) throws -> String {
    let time = try XCTUnwrap(SpokenTime(text), text)
    let (moment, _) = try time.resolve(now: now ?? self.now, washington, calendar: calendar)
    return "\(moment.text) \(moment.date.year)-\(moment.date.month)-\(moment.date.day)"
  }

  // MARK: Reading the words

  /// The request the feature is for, in the words speech gives for it.
  func testTomorrowAtOneTillSet() throws {
    for text in [
      "tomorrow at 1 till set", "tomorrow at 1 til set", "Tomorrow at 1 'til set.", "tomorrow at one till set",
      "tomorrow at 1 tilset", "tomorrow at 1:00 tilset", "tomorrow, 1 until sunset", "1 till set tomorrow",
      "tomorrow at 1 hour before sunset", "tomorrow an hour before the sun sets",
      "1 o’clock till set tomorrow", "1 to sunset tomorrow", "the 3rd at 1 tilset",
    ] {
      XCTAssertEqual(try placed(text), "1:00 tilset 2027-1-3", text)
    }
    let (moment, start) = try SpokenTime("tomorrow at 1 till set")!.resolve(
      now: now, washington, calendar: calendar)
    let sunset = try XCTUnwrap(SunCycle.on(moment.date, washington)).sunset
    XCTAssertEqual(sunset.timeIntervalSince(start), 3600, accuracy: 1.5)
    XCTAssertEqual(HorizonTime.at(start, washington)?.text, "1:00 tilset")
  }

  func testEveryLabel() {
    for (text, label) in [
      ("2 past rise", HorizonLabel.pastrise), ("2 passed rise", .pastrise), ("2 after sunrise", .pastrise),
      ("2 pastrise", .pastrise), ("2 till rise", .tilrise), ("2 tilrise", .tilrise),
      ("2 before sunrise", .tilrise), ("2 past set", .pastset), ("2 pastset", .pastset),
      ("2 hours after sunset", .pastset), ("2 tilset", .tilset),
    ] {
      XCTAssertEqual(SpokenTime(text), SpokenTime(label: label, minutes: 120), text)
    }
  }

  func testCounts() {
    for (text, minutes) in [
      ("1:30", 90), ("1 30", 90), ("one thirty", 90), ("130", 90), ("one oh five", 65), ("1:05", 65),
      ("one forty five", 105), ("1 hour and 30 minutes", 90), ("1 hour 30", 90), ("an hour and a half", 90),
      ("one and a half hours", 90), ("1.5 hours", 90), ("2 and a quarter hours", 135), ("2 hours and a half", 150),
      ("half an hour", 30), ("a half hour", 30), ("half", 30), ("a quarter", 15), ("quarter of an hour", 15),
      ("three quarters of an hour", 45), ("45 minutes", 45), ("forty-five minutes", 45), ("1 minute", 1),
      ("20 min", 20), ("an hour", 60), ("2h15", 135), ("10", 600), ("0", 0),
    ] {
      XCTAssertEqual(SpokenTime("\(text) tilset")?.minutes, minutes, text)
    }
  }

  func testCrossings() {
    XCTAssertEqual(SpokenTime("at sunset"), SpokenTime(label: .pastset, minutes: 0))
    XCTAssertEqual(SpokenTime("tomorrow at sunrise"), SpokenTime(day: .ahead(1), label: .pastrise, minutes: 0))
    XCTAssertNil(SpokenTime("at set"))
  }

  func testLength() {
    XCTAssertEqual(
      SpokenTime("tomorrow at 1 till set for two hours"),
      SpokenTime(day: .ahead(1), label: .tilset, minutes: 60, length: 120))
    XCTAssertEqual(
      SpokenTime("for 45 minutes at 2 past rise"), SpokenTime(label: .pastrise, minutes: 120, length: 45))
    XCTAssertNil(SpokenTime("1 till set for 2"))
  }

  /// Anything not understood whole is asked again, never guessed at.
  func testWhatIsNotOneTime() {
    for text in [
      "", "tomorrow", "1", "tomorrow at 1", "tomorrow at 3 pm", "before sunset", "till set", "1 sunset",
      "dinner at 1 till set", "1 till set with Sam", "from 1 past rise to 2 till set", "1 till 2 set",
      "today tomorrow at 1 till set", "1 2 till set", "1:75 till set", "30 hours before sunset",
      "tomorrow next Friday 1 till set", "99999999999999999999999 till set", "1.3.4 till set",
      "999999999999999999:30 till set", "99999999999999999999 and a half till set",
    ] {
      XCTAssertNil(SpokenTime(text), text)
    }
  }

  // MARK: Placing it

  func testDays() throws {
    for (text, expected) in [
      ("today at 1 tilset", "1:00 tilset 2027-1-2"),
      ("this evening at 1 pastset", "1:00 pastset 2027-1-2"),
      ("day after tomorrow at 1 tilset", "1:00 tilset 2027-1-4"),
      ("the day after tomorrow at 1 tilset", "1:00 tilset 2027-1-4"),
      ("in 3 days at 1 tilset", "1:00 tilset 2027-1-5"),
      ("in a week at 1 tilset", "1:00 tilset 2027-1-9"),
      ("Monday at 1 tilset", "1:00 tilset 2027-1-4"),
      ("this Friday at 1 tilset", "1:00 tilset 2027-1-8"),
      // The week after this one, which ends today.
      ("next Friday at 1 tilset", "1:00 tilset 2027-1-8"),
      ("next Saturday at 1 tilset", "1:00 tilset 2027-1-9"),
      ("January 5 at 1 tilset", "1:00 tilset 2027-1-5"),
      ("January 5 30 minutes before sunset", "0:30 tilset 2027-1-5"),
      ("1 tilset on January 5th", "1:00 tilset 2027-1-5"),
      ("5th of June at 1 tilset", "1:00 tilset 2027-6-5"),
      ("June fifth at 1 tilset", "1:00 tilset 2027-6-5"),
      ("5 June 2028 at 1 tilset", "1:00 tilset 2028-6-5"),
      ("May twenty first at 1 tilset", "1:00 tilset 2027-5-21"),
      ("January 1 at 1 tilset", "1:00 tilset 2028-1-1"),
      ("the 1st at 1 tilset", "1:00 tilset 2027-2-1"),
      ("the 31st at 1 tilset", "1:00 tilset 2027-1-31"),
      ("Friday the 8th at 1 tilset", "1:00 tilset 2027-1-8"),
      ("February 29 at 1 tilset", "1:00 tilset 2028-2-29"),
    ] {
      XCTAssertEqual(try placed(text), expected, text)
    }
  }

  func testNextFridayIsInTheWeekAfter() throws {
    // A Wednesday.
    let wednesday = instant(2027, 1, 6, 10)
    XCTAssertEqual(try placed("Friday at 1 tilset", now: wednesday), "1:00 tilset 2027-1-8")
    XCTAssertEqual(try placed("next Friday at 1 tilset", now: wednesday), "1:00 tilset 2027-1-15")
  }

  /// With no day, it's the next time it comes round.
  func testNoDayIsTheNextOne() throws {
    XCTAssertEqual(try placed("1 tilset"), "1:00 tilset 2027-1-2")
    XCTAssertEqual(try placed("1 pastrise"), "1:00 pastrise 2027-1-3")
    // After the day's time has gone, a weekday is next week's.
    XCTAssertEqual(try placed("Saturday at 1 pastrise"), "1:00 pastrise 2027-1-9")
    XCTAssertEqual(try placed("Saturday at 1 tilset"), "1:00 tilset 2027-1-2")
  }

  /// A day's page opens with the night before its sunrise, so a night's
  /// tilrise is on the next one.
  func testNights() throws {
    XCTAssertEqual(try placed("tomorrow at 1 tilrise"), "1:00 tilrise 2027-1-3")
    XCTAssertEqual(try placed("tomorrow morning at 1 tilrise"), "1:00 tilrise 2027-1-3")
    XCTAssertEqual(try placed("tonight at 1 tilrise"), "1:00 tilrise 2027-1-3")
    XCTAssertEqual(try placed("tonight at 2 pastset"), "2:00 pastset 2027-1-2")
    XCTAssertEqual(try placed("tomorrow night at 1 tilrise"), "1:00 tilrise 2027-1-4")
    XCTAssertEqual(try placed("Friday night at 3 tilrise"), "3:00 tilrise 2027-1-9")
    // At three in the morning, the night is the one already under way.
    XCTAssertEqual(
      try placed("tonight at 1 tilrise", now: instant(2027, 1, 2, 3)), "1:00 tilrise 2027-1-2")
  }

  /// Six hours before a winter sunset reads as pastrise, and is still six
  /// hours before sunset.
  func testACountPastTheMiddleIsKept() throws {
    let (moment, start) = try SpokenTime("tomorrow at 6 till set")!.resolve(
      now: now, washington, calendar: calendar)
    let sunset = try XCTUnwrap(SunCycle.on(moment.date, washington)).sunset
    XCTAssertEqual(sunset.timeIntervalSince(start), 6 * 3600, accuracy: 1.5)
    XCTAssertEqual(HorizonTime.flipside(at: start, washington)?.text, "6:00 tilset")
  }

  func testWhatCannotBePlaced() throws {
    func failure(_ text: String, at place: HorizonCoordinates) throws -> SpokenTime.Failure? {
      let time = try XCTUnwrap(SpokenTime(text), text)
      do {
        _ = try time.resolve(now: now, place, calendar: calendar)
        return nil
      } catch { return error as? SpokenTime.Failure }
    }
    XCTAssertEqual(try failure("February 30 at 1 tilset", at: washington), .noSuchDate)
    XCTAssertEqual(try failure("February 29 2027 at 1 tilset", at: washington), .noSuchDate)
    XCTAssertEqual(try failure("Monday January 5 at 1 tilset", at: washington), .noSuchDate)
    guard case .countTooLong(let date, let longest)? = try failure("tomorrow at 11 tilset", at: washington)
    else { return XCTFail("A winter day isn't 11 hours") }
    XCTAssertEqual(date, CalendarDate(year: 2027, month: 1, day: 3))
    XCTAssertEqual(longest, 9 * 60 + 33, accuracy: 5)
    let svalbard = HorizonCoordinates(latitude: 78.2, longitude: 15.6)
    XCTAssertEqual(try failure("tomorrow at 1 tilset", at: svalbard), .noCrossing)
  }

  // MARK: What Siri is told of ahead

  func testChoicesReadBack() {
    for choice in SpokenTime.choices {
      for text in [choice.text] + choice.synonyms {
        XCTAssertEqual(SpokenTime(text), choice.time, text)
      }
    }
    XCTAssertEqual(Set(SpokenTime.choices.map(\.text)).count, SpokenTime.choices.count)
    XCTAssertTrue(
      SpokenTime.choices.contains {
        $0.text == "tomorrow at 1 tilset" && $0.synonyms.contains("tomorrow at 1 till set")
      })
  }

  /// Apple allows an app 1,000 phrases, each choice in each phrase being one.
  /// It doesn't say whether synonyms count, so this supposes they do: two
  /// phrases take a choice, and a few take none.
  func testChoicesFitSirisLimit() {
    let ways = SpokenTime.choices.reduce(0) { $0 + 1 + $1.synonyms.count }
    XCTAssertLessThanOrEqual(ways * 2, 980)
  }
}
