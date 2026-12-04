import EventKit
import HorizonTimeKit
import Observation
import SwiftUI

/// The person's calendars and events, which calendars they've chosen to hide,
/// and the store used to create new events and keep tethered ones to the sun.
@MainActor @Observable
final class CalendarStore {
  enum Access {
    case undetermined
    case granted
    /// Denied, restricted, or write-only, none of which can read events.
    case denied
  }

  private(set) var access: Access
  /// Every event calendar, grouped by account and sorted for the picker.
  private(set) var calendars: [EKCalendar] = []
  /// Bumped whenever the event store changes, so a view showing events
  /// fetches them again.
  private(set) var revision = 0
  private(set) var hidden: HiddenCalendars

  @ObservationIgnored private let eventStore = EKEventStore()
  @ObservationIgnored private let defaults: UserDefaults
  @ObservationIgnored private let tethers: SunTetherKeeper

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    hidden = HiddenCalendars.load(from: defaults)
    access = Self.currentAccess()
    tethers = SunTetherKeeper(eventStore: eventStore)
    if access == .granted { reloadCalendars() }
    syncTethers()

    // The store lives as long as the app, so the observer is never removed.
    _ = NotificationCenter.default.addObserver(
      forName: .EKEventStoreChanged, object: eventStore, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated { self?.storeChanged() }
    }
  }

  func requestAccess() async {
    _ = try? await eventStore.requestFullAccessToEvents()
    refreshAccess()
  }

  /// Moves tethered events that need it: after a change, and whenever the app
  /// comes forward, as repeats are carried further ahead with time.
  func syncTethers() {
    guard access == .granted else { return }
    tethers.sync()
  }

  /// Picks up a permission changed in Settings while the app was away.
  func refreshAccess() {
    let current = Self.currentAccess()
    guard current != access else { return }
    access = current
    if access == .granted { reloadCalendars() }
    revision += 1
  }

  func isVisible(_ calendar: EKCalendar) -> Bool {
    !hidden.contains(calendar.key)
  }

  func setVisible(_ visible: Bool, _ calendar: EKCalendar) {
    hidden.setHidden(!visible, calendar.key)
    hidden.save(to: defaults)
  }

  /// The calendar a new event defaults to: the system's default where it's
  /// visible and writable, otherwise the first visible writable calendar, or
  /// any writable fallback.
  var defaultNewEventCalendar: EKCalendar? {
    guard access == .granted else { return nil }
    if let fallback = eventStore.defaultCalendarForNewEvents,
      fallback.allowsContentModifications, isVisible(fallback)
    {
      return fallback
    }
    if let visible = calendars.first(where: { isVisible($0) && $0.allowsContentModifications }) {
      return visible
    }
    if let fallback = eventStore.defaultCalendarForNewEvents, fallback.allowsContentModifications {
      return fallback
    }
    return calendars.first(where: \.allowsContentModifications)
  }

  /// Whether at least one calendar accepts new events.
  var canCreateEvents: Bool { defaultNewEventCalendar != nil }

  /// Saves a new event and keeps it to the sun as it says, read at
  /// `coordinates`. Throws what EventKit says where it can't be saved.
  func save(_ new: NewEvent, at coordinates: HorizonCoordinates) throws {
    let event = EKEvent(eventStore: eventStore)
    let title = new.title.trimmingCharacters(in: .whitespacesAndNewlines)
    event.title = title.isEmpty ? "New Event" : title
    event.location = new.location.isEmpty ? nil : new.location
    event.notes = new.notes.isEmpty ? nil : new.notes
    event.startDate = new.start
    event.endDate = new.end
    event.timeZone = .current
    event.calendar =
      calendars.first { $0.calendarIdentifier == new.calendarID && $0.allowsContentModifications }
      ?? defaultNewEventCalendar
    let rule = new.repeats.rule(through: new.repeatsThrough, calendar: .current)
    if let rule { event.addRecurrenceRule(rule) }
    if let offset = new.alert.offset { event.addAlarm(EKAlarm(relativeOffset: offset)) }
    try eventStore.save(event, span: rule == nil ? .thisEvent : .futureEvents, commit: true)
    if let tether = new.tether { tethers.tether(event, by: tether, at: coordinates) }
    // Reloads the timelines now, without waiting for the store's notification.
    reloadCalendars()
    revision += 1
  }

  /// Timed events from visible calendars that overlap `interval`. All-day
  /// events are left out here, so no view can show them: they fall on dates,
  /// which a day running sunrise to sunrise has no place for.
  func events(in interval: DateInterval) -> [EKEvent] {
    guard access == .granted else { return [] }
    let visible = calendars.filter { isVisible($0) }
    // Nothing visible means no events. Handled here rather than trusting
    // EventKit with an empty list, which `calendars: nil` (all of them) sits
    // too close to.
    guard !visible.isEmpty else { return [] }
    let predicate = eventStore.predicateForEvents(
      withStart: interval.start, end: interval.end, calendars: visible)
    return eventStore.events(matching: predicate).filter { !$0.isAllDay }
  }

  private func storeChanged() {
    reloadCalendars()
    revision += 1
    syncTethers()
  }

  private func reloadCalendars() {
    calendars = eventStore.calendars(for: .event).sorted {
      let a = ($0.source?.title ?? "", $0.title)
      let b = ($1.source?.title ?? "", $1.title)
      return a.0.localizedStandardCompare(b.0) == .orderedSame
        ? a.1.localizedStandardCompare(b.1) == .orderedAscending
        : a.0.localizedStandardCompare(b.0) == .orderedAscending
    }
  }

  private static func currentAccess() -> Access {
    switch EKEventStore.authorizationStatus(for: .event) {
    case .fullAccess: .granted
    case .notDetermined: .undetermined
    default: .denied
    }
  }
}

extension EKCalendar {
  var key: CalendarKey {
    CalendarKey(id: calendarIdentifier, sourceID: source?.sourceIdentifier ?? "", title: title)
  }

  var color: Color {
    cgColor.map { Color(cgColor: $0) } ?? .accentColor
  }
}
