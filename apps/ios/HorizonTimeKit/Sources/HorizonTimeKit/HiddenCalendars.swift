import Foundation

/// What identifies a calendar for the picker, taken from EventKit's
/// `EKCalendar` by the app.
public struct CalendarKey: Hashable, Codable, Sendable {
  /// `calendarIdentifier`.
  public var id: String
  /// The account's `sourceIdentifier`.
  public var sourceID: String
  public var title: String

  public init(id: String, sourceID: String, title: String) {
    self.id = id
    self.sourceID = sourceID
    self.title = title
  }
}

/// The calendars the person has hidden, kept as a list of hidden ones rather
/// than visible ones, so a calendar added later shows up without anyone
/// having to find the picker.
///
/// EventKit can hand a calendar a new `calendarIdentifier` after a full sync
/// with its server, which would quietly unhide it. So a calendar also counts
/// as hidden when its account and title match a hidden one. The cost is that
/// two calendars sharing a title in one account hide and show together.
public struct HiddenCalendars: Hashable, Codable, Sendable {
  private var keys: Set<CalendarKey>

  public init(_ keys: Set<CalendarKey> = []) {
    self.keys = keys
  }

  public func contains(_ calendar: CalendarKey) -> Bool {
    keys.contains {
      $0.id == calendar.id || ($0.sourceID == calendar.sourceID && $0.title == calendar.title)
    }
  }

  public mutating func setHidden(_ hidden: Bool, _ calendar: CalendarKey) {
    if hidden {
      keys.insert(calendar)
    } else {
      keys = keys.filter {
        !($0.id == calendar.id || ($0.sourceID == calendar.sourceID && $0.title == calendar.title))
      }
    }
  }

  // MARK: Persistence

  private static let defaultsKey = "hiddenCalendars.v1"

  /// What was saved, or nothing hidden if nothing was, or if what was saved
  /// doesn't decode: showing every calendar is the safe way to be wrong.
  public static func load(from defaults: UserDefaults) -> HiddenCalendars {
    guard let data = defaults.data(forKey: defaultsKey),
      let hidden = try? JSONDecoder().decode(HiddenCalendars.self, from: data)
    else { return HiddenCalendars() }
    return hidden
  }

  public func save(to defaults: UserDefaults) {
    // Encoding a set of strings can't fail.
    defaults.set(try! JSONEncoder().encode(self), forKey: Self.defaultsKey)
  }
}
