import Foundation

/// A calendar event the person has tethered to the sun: what the app has to
/// remember, since the calendar holds only clock times.
public struct TetheredEvent: Hashable, Codable, Sendable {
  /// Every identifier the calendar knows the event by.
  public var keys: Set<String>
  public var repeats: Bool
  public private(set) var anchor: SunAnchor
  /// Where the event's sun is read: where the person was when tethering it.
  public let coordinates: HorizonCoordinates
  /// The date of the sun cycle holding `start`.
  public private(set) var date: CalendarDate
  /// The clock start `anchor` stands for: a one-time event's as last seen,
  /// a repeat's first.
  public private(set) var start: Date

  /// Nil where the sun doesn't cross the horizon around `start`.
  public init?(
    keys: Set<String>, repeats: Bool, start: Date, tether: SunTether,
    coordinates: HorizonCoordinates
  ) {
    guard let captured = SunAnchor.capture(start, tether: tether, coordinates) else { return nil }
    self.keys = keys
    self.repeats = repeats
    self.coordinates = coordinates
    self.start = start
    anchor = captured.anchor
    date = captured.date
  }

  /// An identifier without the suffix EventKit gives an occurrence moved out
  /// of its series, so every occurrence of a series shares one key.
  public static func key(_ identifier: String) -> String {
    identifier.range(of: "/RID=").map { String(identifier[..<$0.lowerBound]) } ?? identifier
  }

  /// Whether `other` is at the clock time `start` is, whatever its date: how
  /// a move to another date is told from a change of time.
  public func isAtSameTime(_ other: Date, calendar: Calendar) -> Bool {
    func seconds(_ instant: Date) -> Int {
      let parts = calendar.dateComponents([.hour, .minute, .second], from: instant)
      return parts.hour! * 3600 + parts.minute! * 60 + parts.second!
    }
    return abs(seconds(other) - seconds(start)) < 60
  }

  /// How many dates `clock` is after `start`.
  private func days(to clock: Date, calendar: Calendar) -> Int {
    calendar.dateComponents(
      [.day], from: calendar.startOfDay(for: start), to: calendar.startOfDay(for: clock)
    ).day!
  }

  /// Where the anchor falls on the date `clock` is on: the time an event, or
  /// an occurrence, at that clock time should really start. Nil where that
  /// date has no sunrise or sunset.
  public func sunStart(onDateOf clock: Date, calendar: Calendar) -> Date? {
    anchor.instant(on: date.adding(days: days(to: clock, calendar: calendar)), coordinates)
  }

  /// What to do about a one-time event the calendar now has starting at
  /// `current`.
  public enum Change: Equatable, Sendable {
    case none
    /// Its date changed and not its time: move it to keep to the sun.
    case retime(Date)
    /// Its time was changed, which is the person choosing a new place.
    case recapture
  }

  public func change(startingAt current: Date, calendar: Calendar) -> Change {
    if abs(current.timeIntervalSince(start)) < 60 { return .none }
    guard isAtSameTime(current, calendar: calendar),
      let sunStart = sunStart(onDateOf: current, calendar: calendar)
    else { return .recapture }
    return .retime(sunStart)
  }

  /// Records that the event was moved to `sunStart`, keeping the anchor.
  public mutating func moved(to sunStart: Date, onDateOf clock: Date, calendar: Calendar) {
    date = date.adding(days: days(to: clock, calendar: calendar))
    start = sunStart
  }

  /// Takes the anchor afresh from `current`, tethered as before. Left as it
  /// was where the sun doesn't cross the horizon around `current`.
  public mutating func recapture(at current: Date) {
    guard let captured = SunAnchor.capture(current, tether: anchor.tether, coordinates) else { return }
    anchor = captured.anchor
    date = captured.date
    start = current
  }
}

/// The tethered events, kept in a JSON file.
public struct TetherLibrary: Hashable, Codable, Sendable {
  public var events: [TetheredEvent] = []

  public init() {}

  /// Replaces whatever was kept under any of `event`'s keys.
  public mutating func keep(_ event: TetheredEvent) {
    remove(event.keys)
    events.append(event)
  }

  /// What's kept under any of `keys`: how an event opened for editing finds
  /// what it's tied to.
  public func event(matching keys: Set<String>) -> TetheredEvent? {
    events.first { !$0.keys.isDisjoint(with: keys) }
  }

  public mutating func remove(_ keys: Set<String>) {
    events.removeAll { !$0.keys.isDisjoint(with: keys) }
  }

  /// What the file holds, or nothing where there's no file yet. A file that
  /// is there and can't be read throws, so it isn't saved over.
  public static func load(from url: URL) throws -> TetherLibrary {
    guard FileManager.default.fileExists(atPath: url.path) else { return TetherLibrary() }
    return try JSONDecoder().decode(TetherLibrary.self, from: Data(contentsOf: url))
  }

  public func save(to url: URL) throws {
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try JSONEncoder().encode(self).write(to: url, options: .atomic)
  }
}
