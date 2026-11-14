import EventKit
import HorizonTimeKit
import Observation
import SwiftUI

/// The person's calendars and events, read-only, and which calendars they've
/// chosen to hide.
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

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    hidden = HiddenCalendars.load(from: defaults)
    access = Self.currentAccess()
    if access == .granted { reloadCalendars() }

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

  /// When an event runs and which calendar it's in, all the year view
  /// draws of it.
  struct EventTime: Sendable {
    let start: Date
    let end: Date
    let calendarID: String
  }

  /// The events `events(in:)` would give for `interval`, reduced to their
  /// times and calendars, and read off the main actor. A year of a busy
  /// calendar takes EventKit a while, and `events(matching:)` blocks the
  /// thread it's called on, so Apple's documentation suggests calling it
  /// from another one rather than the main thread.
  func eventTimes(in interval: DateInterval) async -> [EventTime] {
    guard access == .granted else { return [] }
    let visible = calendars.filter { isVisible($0) }
    // As in `events(in:)`: nothing visible means no events.
    guard !visible.isEmpty else { return [] }
    let query = UncheckedSendable(
      value: (
        store: eventStore,
        predicate: eventStore.predicateForEvents(
          withStart: interval.start, end: interval.end, calendars: visible)
      ))
    return await Task.detached(priority: .userInitiated) {
      query.value.store.events(matching: query.value.predicate)
        .filter { !$0.isAllDay }
        .compactMap { event in
          guard let start = event.startDate else { return nil }
          return EventTime(
            start: start, end: event.endDate ?? start, calendarID: event.calendar?.calendarIdentifier ?? "")
        }
    }.value
  }

  /// The colour of the calendar called `id`, among those the store has.
  func color(ofCalendar id: String) -> Color? {
    calendars.first { $0.calendarIdentifier == id }?.color
  }

  private func storeChanged() {
    reloadCalendars()
    revision += 1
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

/// A value handed to another thread although its type doesn't say it can
/// be: here the event store and a query of it, which Apple's documentation
/// for `events(matching:)` has run on a thread other than the main one.
private struct UncheckedSendable<Value>: @unchecked Sendable {
  let value: Value
}
