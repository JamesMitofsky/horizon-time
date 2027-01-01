import Foundation
import XCTest

@testable import HorizonTimeKit

final class SunTetherTests: XCTestCase {
  private let washington = HorizonCoordinates(latitude: 38.9, longitude: -77.04)
  private let december = CalendarDate(year: 2026, month: 12, day: 4)
  private let march = CalendarDate(year: 2027, month: 3, day: 4)

  private var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/New_York")!
    return calendar
  }

  private func cycle(_ date: CalendarDate) throws -> SunCycle {
    try XCTUnwrap(SunCycle.on(date, washington))
  }

  private func clock(_ month: Int, _ day: Int, _ hour: Int, _ minute: Int, year: Int = 2027) -> Date {
    calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
  }

  /// The promise: at solar noon today is at solar noon three months on.
  func testSolarNoonStaysSolarNoon() throws {
    for tether in [SunTether.nearestMark, .daylightFraction] {
      let captured = try XCTUnwrap(
        SunAnchor.capture(try cycle(december).midday, tether: tether, washington))
      XCTAssertEqual(captured.date, december)
      let later = try XCTUnwrap(captured.anchor.instant(on: march, washington))
      XCTAssertEqual(later.timeIntervalSince(try cycle(march).midday), 0, accuracy: 2, "\(tether)")
    }
  }

  /// A reading holds its count from the crossing, so a noon event drifts.
  func testReadingHoldsTheCountFromSunrise() throws {
    let start = try cycle(december).sunrise.addingTimeInterval(2 * 3600 + 1)
    let anchor = try XCTUnwrap(SunAnchor.capture(start, tether: .reading, washington)).anchor
    XCTAssertEqual(anchor.summary, "2:00 pastrise")
    let later = try XCTUnwrap(anchor.instant(on: march, washington))
    XCTAssertEqual(HorizonTime.at(later, washington)?.text, "2:00 pastrise")
  }

  func testSummariesSayWhatIsHeld() throws {
    let day = try cycle(december)
    func summary(_ instant: Date, _ tether: SunTether) -> String? {
      SunAnchor.capture(instant, tether: tether, washington)?.anchor.summary
    }
    XCTAssertEqual(summary(day.midday, .nearestMark), "At solar noon")
    XCTAssertEqual(summary(day.midday.addingTimeInterval(-30 * 60), .nearestMark), "30 min before solar noon")
    XCTAssertEqual(summary(day.sunset.addingTimeInterval(-75 * 60 - 1), .nearestMark), "1 h 15 min before sunset")
    XCTAssertEqual(summary(day.sunset.addingTimeInterval(-75 * 60 - 1), .reading), "1:15 tilset")
    XCTAssertEqual(summary(day.midday, .daylightFraction), "50% through the daylight")
  }

  /// The choice names what's held, without the amount.
  func testTiesNameWhatIsHeld() throws {
    let day = try cycle(december)
    func tie(_ instant: Date, _ tether: SunTether) -> String? {
      SunAnchor.capture(instant, tether: tether, washington)?.anchor.tie
    }
    XCTAssertEqual(tie(day.midday.addingTimeInterval(-90 * 60), .nearestMark), "Distance to solar noon")
    XCTAssertEqual(tie(day.sunset.addingTimeInterval(20 * 60), .nearestMark), "Distance to sunset")
    XCTAssertEqual(tie(day.midday, .daylightFraction), "Percent through the daytime")
    XCTAssertEqual(tie(day.sunset.addingTimeInterval(3600), .daylightFraction), "Percent through the nighttime")
    XCTAssertEqual(tie(day.sunrise.addingTimeInterval(3 * 3600), .reading), "Pastrise")
    XCTAssertEqual(tie(day.sunset.addingTimeInterval(-3600), .reading), "Tilset")
  }

  /// Each tether finds its own instant again on the date it was taken on,
  /// day and night, either side of every mark.
  func testCaptureThenResolveReturnsTheInstant() throws {
    let day = try cycle(december)
    for hours in stride(from: 0.25, to: 23.5, by: 0.75) {
      let instant = day.sunrise.addingTimeInterval(hours * 3600)
      for tether in SunTether.allCases {
        let captured = try XCTUnwrap(SunAnchor.capture(instant, tether: tether, washington))
        let resolved = try XCTUnwrap(captured.anchor.instant(on: captured.date, washington))
        XCTAssertEqual(resolved.timeIntervalSince(instant), 0, accuracy: 2, "\(tether) at \(hours) h")
      }
    }
  }

  func testNoAnchorWhereTheSunDoesNotSet() {
    let tromso = HorizonCoordinates(latitude: 69.65, longitude: 18.96)
    XCTAssertNil(SunAnchor.capture(clock(6, 21, 12, 0), tether: .nearestMark, tromso))
  }

  func testSnapsToQuarterHoursOfHorizonTime() throws {
    let day = try cycle(december)
    let nearNoon = SunSnap.nearest(day.midday.addingTimeInterval(5 * 60), washington)
    XCTAssertEqual(nearNoon.timeIntervalSince(day.midday), 0, accuracy: 1)
    let morning = SunSnap.nearest(day.sunrise.addingTimeInterval(3600 + 4 * 60), washington)
    XCTAssertEqual(HorizonTime.at(morning, washington)?.text, "1:00 pastrise")
    let evening = SunSnap.nearest(day.sunset.addingTimeInterval(-3600 - 4 * 60), washington)
    XCTAssertEqual(HorizonTime.at(evening, washington)?.text, "1:00 tilset")
  }

  func testSnappedIntervalStaysInsideTheTimeline() throws {
    let day = try cycle(december)
    let extent = DateInterval(start: day.sunrise.addingTimeInterval(-3600), duration: 6 * 3600)
    for raw in [extent.start, extent.end] {
      let snapped = SunSnap.interval(startingNear: raw, duration: 3600, in: extent, washington)
      XCTAssertGreaterThanOrEqual(snapped.start, extent.start)
      XCTAssertLessThanOrEqual(snapped.end, extent.end)
      XCTAssertEqual(snapped.duration, 3600)
    }
  }

  private func tetheredNoon() throws -> TetheredEvent {
    try XCTUnwrap(
      TetheredEvent(
        keys: ["a"], repeats: false, start: try cycle(december).midday, tether: .nearestMark,
        coordinates: washington))
  }

  /// A move to another date alone keeps to the sun, across a daylight-saving
  /// change too.
  func testMovingTheDateRetimes() throws {
    var event = try tetheredNoon()
    let parts = calendar.dateComponents([.hour, .minute, .second], from: event.start)
    let moved = calendar.date(
      bySettingHour: parts.hour!, minute: parts.minute!, second: parts.second!,
      of: clock(4, 4, 0, 0))!
    guard case .retime(let sunStart) = event.change(startingAt: moved, calendar: calendar) else {
      return XCTFail("expected a retime")
    }
    let noon = try cycle(CalendarDate(year: 2027, month: 4, day: 4)).midday
    XCTAssertEqual(sunStart.timeIntervalSince(noon), 0, accuracy: 2)

    event.moved(to: sunStart, onDateOf: moved, calendar: calendar)
    XCTAssertEqual(event.date, CalendarDate(year: 2027, month: 4, day: 4))
    XCTAssertEqual(event.change(startingAt: sunStart, calendar: calendar), .none)
  }

  func testChangingTheTimeTakesANewAnchor() throws {
    var event = try tetheredNoon()
    let later = event.start.addingTimeInterval(2 * 3600)
    XCTAssertEqual(event.change(startingAt: later, calendar: calendar), .recapture)
    event.recapture(at: later)
    XCTAssertEqual(event.anchor.summary, "2 h after solar noon")
  }

  func testOccurrencesShareAKey() {
    XCTAssertEqual(TetheredEvent.key("ABC/RID=818272800"), "ABC")
    XCTAssertEqual(TetheredEvent.key("ABC"), "ABC")
  }

  func testLibraryRoundTripsAndNeverOverwritesWhatItCannotRead() throws {
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent(UUID().uuidString).appendingPathComponent("tethers.json")
    defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
    XCTAssertEqual(try TetherLibrary.load(from: url), TetherLibrary())

    var library = TetherLibrary()
    library.keep(try tetheredNoon())
    library.keep(try tetheredNoon())
    XCTAssertEqual(library.events.count, 1)
    try library.save(to: url)
    XCTAssertEqual(try TetherLibrary.load(from: url), library)

    try Data("nonsense".utf8).write(to: url)
    XCTAssertThrowsError(try TetherLibrary.load(from: url))
  }

  /// An event opened for editing is found by any identifier it shares.
  func testLibraryFindsAnEventByAnyOfItsKeys() throws {
    var library = TetherLibrary()
    var noon = try tetheredNoon()
    noon.keys = ["a", "b"]
    library.keep(noon)
    XCTAssertEqual(library.event(matching: ["b", "z"]), noon)
    XCTAssertNil(library.event(matching: ["z"]))
    library.remove(["a"])
    XCTAssertNil(library.event(matching: ["b"]))
  }

  /// An unreadable file is moved aside rather than kept from being saved
  /// over for good, and what was in it is still there to be looked at.
  func testAnUnreadableLibraryIsSetAside() throws {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let url = folder.appendingPathComponent("tethers.json")
    defer { try? FileManager.default.removeItem(at: folder) }
    XCTAssertNil(try TetherLibrary.loadSettingAside(from: url).setAside)

    var library = TetherLibrary()
    library.keep(try tetheredNoon())
    try library.save(to: url)
    let read = try TetherLibrary.loadSettingAside(from: url)
    XCTAssertEqual(read.library, library)
    XCTAssertNil(read.setAside)

    try Data("nonsense".utf8).write(to: url)
    let recovered = try TetherLibrary.loadSettingAside(
      from: url, now: Date(timeIntervalSince1970: 42))
    XCTAssertEqual(recovered.library, TetherLibrary())
    let aside = try XCTUnwrap(recovered.setAside)
    XCTAssertEqual(aside.lastPathComponent, "tethers.unreadable-42.json")
    XCTAssertEqual(try Data(contentsOf: aside), Data("nonsense".utf8))
    XCTAssertFalse(FileManager.default.fileExists(atPath: url.path))
    try recovered.library.save(to: url)
    XCTAssertEqual(try TetherLibrary.load(from: url), TetherLibrary())
  }

  /// A one-time event is let go a while after it's past; a repeat never is,
  /// however long ago it began.
  func testSettledOneTimeEventsAreLetGo() throws {
    let once = try tetheredNoon()
    var repeating = try tetheredNoon()
    repeating.keys = ["b"]
    repeating.repeats = true
    var library = TetherLibrary()
    library.keep(once)
    library.keep(repeating)

    library.removeSettled(asOf: once.start.addingTimeInterval(TetheredEvent.settling - 60))
    XCTAssertEqual(library.events.count, 2)
    library.removeSettled(asOf: once.start.addingTimeInterval(TetheredEvent.settling + 60))
    XCTAssertEqual(library.events, [repeating])
  }

  /// A file from before the calendar was kept still reads, and the calendar
  /// is kept once known.
  func testTheCalendarIsOptionalInTheFile() throws {
    var noon = try tetheredNoon()
    var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(noon)) as! [String: Any]
    XCTAssertNil(json["calendar"])
    noon.calendar = "work"
    let encoded = try JSONEncoder().encode(noon)
    XCTAssertEqual(try JSONDecoder().decode(TetheredEvent.self, from: encoded), noon)
    json = try JSONSerialization.jsonObject(with: encoded) as! [String: Any]
    XCTAssertEqual(json["calendar"] as? String, "work")
  }
}
