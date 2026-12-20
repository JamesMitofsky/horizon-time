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
  /// The identifier of the calendar the event was last seen in, nil where it
  /// hasn't been yet (a file from before this was kept). It's what tells an
  /// event deleted from a calendar that's there from one in a calendar that
  /// isn't, for now, such as an account turned off in Settings.
  public var calendar: String?

  /// How long after its start a one-time event is let go: by then it's
  /// done, and the person moving it to another date is rare enough not to be
  /// worth looking it up on every sync.
  public static let settling: TimeInterval = 30 * 86_400

  /// Nil where the sun doesn't cross the horizon around `start`.
  public init?(
    keys: Set<String>, repeats: Bool, start: Date, tether: SunTether,
    coordinates: HorizonCoordinates, calendar: String? = nil
  ) {
    guard let captured = SunAnchor.capture(start, tether: tether, coordinates) else { return nil }
    self.keys = keys
    self.repeats = repeats
    self.calendar = calendar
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

  /// Whether this is a one-time event that started more than `settling`
  /// before `now`, so nothing need be kept for it.
  public func isSettled(asOf now: Date) -> Bool {
    !repeats && start < now.addingTimeInterval(-Self.settling)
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

  /// Lets go of every one-time event settled by `now`, as
  /// `TetheredEvent.isSettled(asOf:)` says.
  public mutating func removeSettled(asOf now: Date) {
    events.removeAll { $0.isSettled(asOf: now) }
  }

  /// What the file holds, or nothing where there's no file yet. A file that
  /// is there and can't be read throws, so it isn't saved over.
  public static func load(from url: URL) throws -> TetherLibrary {
    guard FileManager.default.fileExists(atPath: url.path) else { return TetherLibrary() }
    return try JSONDecoder().decode(TetherLibrary.self, from: Data(contentsOf: url))
  }

  /// What the file holds, as `load(from:)` reads it, except that a file
  /// that can't be read is moved aside, beside it, and an empty library
  /// starts in its place: left where it was, it would keep every tether
  /// from being saved for good. `setAside` is where it went, nil where
  /// nothing was moved. Throws only where it can't be moved either.
  public static func loadSettingAside(
    from url: URL, now: Date = Date()
  ) throws -> (library: TetherLibrary, setAside: URL?) {
    do {
      return (try load(from: url), nil)
    } catch {
      let stamp = Int(now.timeIntervalSince1970)
      let name = url.deletingPathExtension().lastPathComponent
      let aside = url.deletingLastPathComponent()
        .appendingPathComponent("\(name).unreadable-\(stamp).\(url.pathExtension)")
      try? FileManager.default.removeItem(at: aside)
      try FileManager.default.moveItem(at: url, to: aside)
      return (TetherLibrary(), aside)
    }
  }

  public func save(to url: URL) throws {
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try JSONEncoder().encode(self).write(to: url, options: .atomic)
  }
}
