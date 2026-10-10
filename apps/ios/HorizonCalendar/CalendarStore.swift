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

  @ObservationIgnored private let source: any EventSource
  @ObservationIgnored private let defaults: UserDefaults

  init(source: any EventSource = EventKitSource(), defaults: UserDefaults = .standard) {
    self.source = source
    self.defaults = defaults
    hidden = HiddenCalendars.load(from: defaults)
    access = source.access
    if access == .granted { reloadCalendars() }
    source.onChange { [weak self] in self?.storeChanged() }
  }

  func requestAccess() async {
    await source.requestAccess()
    refreshAccess()
  }

  /// Picks up a permission changed in Settings while the app was away.
  func refreshAccess() {
    let current = source.access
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

  /// Events from visible calendars that overlap `interval`, all-day ones
  /// included.
  func events(in interval: DateInterval) -> [EKEvent] {
    guard access == .granted else { return [] }
    let visible = calendars.filter { isVisible($0) }
    // Nothing visible means no events. Handled here rather than trusting
    // EventKit with an empty list, which `calendars: nil` (all of them) sits
    // too close to.
    guard !visible.isEmpty else { return [] }
    return source.events(in: interval, calendars: visible)
  }

  /// When each timed event from a visible calendar that starts in
  /// `interval` starts, for placing the top of a day's timeline.
  func timedEventStarts(in interval: DateInterval) -> [Date] {
    events(in: interval)
      .filter { !$0.isAllDay && interval.start <= $0.startDate && $0.startDate < interval.end }
      .map(\.startDate)
  }

  private func storeChanged() {
    reloadCalendars()
    revision += 1
  }

  private func reloadCalendars() {
    calendars = source.calendars().sorted {
      let a = ($0.source?.title ?? "", $0.title)
      let b = ($1.source?.title ?? "", $1.title)
      return a.0.localizedStandardCompare(b.0) == .orderedSame
        ? a.1.localizedStandardCompare(b.1) == .orderedAscending
        : a.0.localizedStandardCompare(b.0) == .orderedAscending
    }
  }
}

/// Where a `CalendarStore` reads calendars and events from: EventKit in the
/// app, and events made in memory in previews (`SampleEventSource`).
@MainActor protocol EventSource: AnyObject {
  /// The permission as it stands now.
  var access: CalendarStore.Access { get }
  func requestAccess() async
  /// Every event calendar, in no particular order.
  func calendars() -> [EKCalendar]
  /// Events from `calendars` that overlap `interval`, all-day ones included.
  func events(in interval: DateInterval, calendars: [EKCalendar]) -> [EKEvent]
  /// Calls `handler` whenever the calendars or their events change.
  func onChange(_ handler: @escaping @MainActor @Sendable () -> Void)
}

@MainActor final class EventKitSource: EventSource {
  private let eventStore = EKEventStore()

  var access: CalendarStore.Access {
    switch EKEventStore.authorizationStatus(for: .event) {
    case .fullAccess: .granted
    case .notDetermined: .undetermined
    default: .denied
    }
  }

  func requestAccess() async {
    _ = try? await eventStore.requestFullAccessToEvents()
  }

  func calendars() -> [EKCalendar] {
    eventStore.calendars(for: .event)
  }

  func events(in interval: DateInterval, calendars: [EKCalendar]) -> [EKEvent] {
    let predicate = eventStore.predicateForEvents(
      withStart: interval.start, end: interval.end, calendars: calendars)
    return eventStore.events(matching: predicate)
  }

  func onChange(_ handler: @escaping @MainActor @Sendable () -> Void) {
    // The source lives as long as the app, so the observer is never removed.
    _ = NotificationCenter.default.addObserver(
      forName: .EKEventStoreChanged, object: eventStore, queue: .main
    ) { _ in
      MainActor.assumeIsolated { handler() }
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
