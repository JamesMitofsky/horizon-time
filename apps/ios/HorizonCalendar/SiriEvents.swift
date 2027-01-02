import AppIntents
import Foundation
import HorizonTimeKit

// Adding events by voice, in Horizon Time: "Create an event tomorrow at 1 till
// set in Horizon Time". There are two actions because of how Siri hears an App
// Shortcut: a phrase can only hold a value from a list given to it ahead, and
// anything else has to be asked for (WWDC23, "Spotlight your app with App
// Shortcuts"). `AddEventAtListedTime` is the first, for the times most often
// said, and `AddEvent` asks, for every other.

/// Adds an event at any time that can be said.
struct AddEvent: AppIntent {
  static let title: LocalizedStringResource = "Add Event in Horizon Time"
  static let description = IntentDescription(
    "Adds an event to your calendar at a time counted from sunrise or sunset, such as tomorrow at 1 tilset.")

  @Parameter(
    title: "Time",
    description: "The day and the Horizon Time, such as tomorrow at 1 tilset, or Friday at 2:30 pastrise for 2 hours.",
    requestValueDialog: "When is it?")
  var time: String

  @Parameter(title: "Title", requestValueDialog: "What’s it called?")
  var name: String

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$name) \(\.$time)")
  }

  @Dependency private var store: CalendarStore

  @MainActor
  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard let spoken = SpokenTime(time) else {
      throw $time.needsValueError(
        "I need a time before or after sunrise or sunset, like tomorrow at 1 tilset. When is it?")
    }
    do {
      return .result(dialog: try store.addSpoken(name, at: spoken))
    } catch let failure as SpokenTime.Failure {
      // A time that can't be is asked for again, like one not understood.
      throw $time.needsValueError("\(failure.explanation) When is it?")
    }
  }
}

/// Adds an event at one of the times Siri knows ahead, said in one breath.
struct AddEventAtListedTime: AppIntent {
  static let title: LocalizedStringResource = "Add Event at a Listed Horizon Time"
  static let description = IntentDescription(
    "Adds an event to your calendar today or tomorrow, at a Horizon Time chosen from a list.")

  @Parameter(title: "Time", requestValueDialog: "When is it?")
  var time: ListedTime

  @Parameter(title: "Title", requestValueDialog: "What’s it called?")
  var name: String

  static var parameterSummary: some ParameterSummary {
    Summary("Add \(\.$name) \(\.$time)")
  }

  @Dependency private var store: CalendarStore

  @MainActor
  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard let spoken = SpokenTime(time.id) else { throw SiriEventError.unknownTime }
    do {
      return .result(dialog: try store.addSpoken(name, at: spoken))
    } catch let failure as SpokenTime.Failure {
      throw SiriEventError.impossibleTime(failure)
    }
  }
}

/// A time in the words it's said in, which are also all that's kept of it.
struct ListedTime: AppEntity {
  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Horizon Time"
  static let defaultQuery = ListedTimeQuery()

  /// E.g. `tomorrow at 1 tilset`, which `SpokenTime` reads.
  let id: String
  var synonyms: [String] = []

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(id)", subtitle: nil, image: nil,
      synonyms: synonyms.map { "\($0)" })
  }
}

struct ListedTimeQuery: EntityStringQuery {
  private static let listed = SpokenTime.choices.map { ListedTime(id: $0.text, synonyms: $0.synonyms) }

  func entities(for identifiers: [String]) async throws -> [ListedTime] {
    identifiers.filter { SpokenTime($0) != nil }.map { id in
      Self.listed.first { $0.id == id } ?? ListedTime(id: id)
    }
  }

  /// Any time that's understood, listed or not, or else the listed ones with
  /// these words in them, for searching the list in Shortcuts.
  func entities(matching string: String) async throws -> [ListedTime] {
    if SpokenTime(string) != nil { return [ListedTime(id: string)] }
    return Self.listed.filter { $0.id.localizedStandardContains(string) }
  }

  func suggestedEntities() async throws -> [ListedTime] { Self.listed }
}

/// What can be said to Siri, or run from Spotlight, as soon as the app is
/// installed. Every phrase has to name the app, by its name or one in
/// Info.plist's `INAlternativeAppNames`.
///
/// Siri allows 1,000 phrases in all, each listed time in each phrase being
/// one, so another phrase that takes a time means fewer times
/// (`SpokenTime.choices`).
struct SiriShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: AddEventAtListedTime(),
      phrases: [
        "Create an event \(\.$time) in \(.applicationName)",
        "Add an event \(\.$time) in \(.applicationName)",
      ],
      shortTitle: "Add Event at Time",
      systemImageName: "sunset")
    AppShortcut(
      intent: AddEvent(),
      phrases: [
        "Create an event in \(.applicationName)",
        "Add an event in \(.applicationName)",
        "New event in \(.applicationName)",
        "Create a \(.applicationName) event",
      ],
      shortTitle: "Add Event",
      systemImageName: "calendar.badge.plus")
  }
}

/// Why an event couldn't be added, as Siri says it.
enum SiriEventError: Error, CustomLocalizedStringResourceConvertible {
  case noCalendarAccess
  case noPlace
  case noCalendar
  case unknownTime
  case impossibleTime(SpokenTime.Failure)

  var localizedStringResource: LocalizedStringResource {
    switch self {
    case .noCalendarAccess: "I can’t add to your calendar yet. Open the app and allow full calendar access."
    case .noPlace: "I don’t know where the sun rises for you yet. Open the app once and allow your location."
    case .noCalendar: "None of your calendars can be added to."
    case .unknownTime: "I didn’t understand that time."
    case .impossibleTime(let failure): "\(failure.explanation)"
    }
  }
}

extension SpokenTime.Failure {
  fileprivate var explanation: String {
    switch self {
    case .noSuchDate: return "There’s no such date."
    case .noCrossing: return "The sun doesn’t rise and set where you are then."
    case .countTooLong(let date, let longest):
      let day = CalendarStore.spokenDay(date)
      return "On \(day) there are only \(longest / 60) hours and \(longest % 60) minutes to count."
    }
  }
}

extension CalendarStore {
  /// Adds an event called `title` at `spoken`, kept to its reading, and says
  /// what was added: the reading as it was asked for, and its clock time, so
  /// a time misheard is heard to be.
  func addSpoken(_ title: String, at spoken: SpokenTime) throws -> IntentDialog {
    // Permission can have been given or taken away since the app last ran.
    refreshAccess()
    guard access == .granted else { throw SiriEventError.noCalendarAccess }
    guard canCreateEvents else { throw SiriEventError.noCalendar }
    // The widget can have found a later place than the app has.
    guard let coordinates = HorizonCoordinates.saved(in: .horizonShared) else {
      throw SiriEventError.noPlace
    }
    let (moment, start) = try spoken.resolve(now: .now, coordinates, calendar: .current)
    let event = NewEvent(
      title: title, start: start,
      end: start.addingTimeInterval(Double(spoken.length ?? 60) * 60),
      // A reading was asked for, so that's what holds if it's moved to
      // another date, whichever mark it happens to be nearest.
      tether: .reading)
    try save(event, at: coordinates)
    let reading = SpokenTime.words(moment.label, minutes: moment.minutes)
    let clock = HorizonReadingLabel.clock(start, on: moment.date)
    return "Added \(title) on \(Self.spokenDay(moment.date)) at \(reading), which is \(clock)."
  }

  /// E.g. `Sunday, January 3`.
  fileprivate static func spokenDay(_ date: CalendarDate) -> String {
    noon(of: date, calendar: .current)?.formatted(.dateTime.weekday(.wide).month(.wide).day()) ?? ""
  }
}
