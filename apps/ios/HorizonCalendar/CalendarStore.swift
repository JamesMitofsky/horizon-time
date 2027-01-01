import EventKit
import HorizonTimeKit
import Observation
import SwiftUI

/// The person's calendars and events, which calendars they've chosen to hide,
/// and the store used to create, edit and delete events and keep tethered
/// ones to the sun.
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

  /// The series `event` is an occurrence of, as the event that holds its
  /// rule: `event` itself for an occurrence as the rule made it, and for one
  /// moved on its own, detached, which holds no rule, the series it was
  /// moved out of. Every later occurrence of a tethered repeat is detached,
  /// so this is how one is still known to repeat. Nil for a one-time event.
  func series(of event: EKEvent) -> EKEvent? {
    if event.hasRecurrenceRules { return event }
    guard event.isDetached, let identifier = event.calendarItemExternalIdentifier else { return nil }
    return eventStore.calendarItems(withExternalIdentifier: TetheredEvent.key(identifier))
      .compactMap { $0 as? EKEvent }
      .first { $0.hasRecurrenceRules && $0.calendar == event.calendar }
  }

  /// What `event` is tied to, nil where it's kept to the clock.
  func tether(of event: EKEvent) -> TetheredEvent? {
    tethers.tethered(to: event)
  }

  /// Saves the person's changes to `event`, from `original`, as the sheet
  /// opened, to `edited`. Only what was changed is written, so a repeat or
  /// alerts the sheet can't show stay as they were. `span` is
  /// `.thisEvent` for one occurrence of a repeat alone, which is then left
  /// where it's put; otherwise the event, or the series from this
  /// occurrence on, is kept to the sun as `edited` says.
  func update(
    _ event: EKEvent, from original: NewEvent, to edited: NewEvent, span: EKSpan,
    at coordinates: HorizonCoordinates
  ) throws {
    let before = SunTetherKeeper.keys(of: event)
    let wasRepeating = series(of: event) != nil
    if edited.title != original.title {
      let title = edited.title.trimmingCharacters(in: .whitespacesAndNewlines)
      event.title = title.isEmpty ? "New Event" : title
    }
    if edited.location != original.location {
      event.location = edited.location.isEmpty ? nil : edited.location
    }
    if edited.notes != original.notes { event.notes = edited.notes.isEmpty ? nil : edited.notes }
    event.startDate = edited.start
    event.endDate = edited.end
    if edited.calendarID != original.calendarID,
      let calendar = calendars.first(where: {
        $0.calendarIdentifier == edited.calendarID && $0.allowsContentModifications
      })
    {
      event.calendar = calendar
    }
    let repeatChanged =
      edited.repeats != original.repeats || edited.repeatsThrough != original.repeatsThrough
    let newRule = edited.repeats.rule(through: edited.repeatsThrough, calendar: .current)
    let rewritesRule = span == .futureEvents && repeatChanged && edited.repeats != .custom
    // A detached occurrence holds no rule to rewrite: the series' is
    // rewritten once this save has split it off from here.
    if rewritesRule, !event.isDetached { replaceRule(of: event, with: newRule) }
    if edited.alert != original.alert, edited.alert != .custom {
      for alarm in event.alarms ?? [] { event.removeAlarm(alarm) }
      if let offset = edited.alert.offset { event.addAlarm(EKAlarm(relativeOffset: offset)) }
    }
    // A one-time event made to repeat is saved as a series, as a new one is.
    let saveSpan: EKSpan = wasRepeating || event.hasRecurrenceRules ? span : .thisEvent
    do {
      try eventStore.save(event, span: saveSpan, commit: true)
    } catch {
      // Leaves the event as the calendar has it, not half changed.
      event.reset()
      throw error
    }
    if rewritesRule, event.isDetached, let split = series(of: event) {
      replaceRule(of: split, with: newRule)
      try eventStore.save(split, span: .futureEvents, commit: true)
    }
    if span == .futureEvents || !wasRepeating {
      let retimed =
        edited.start != original.start || edited.tether != original.tether || repeatChanged
      tethers.retether(
        event, before: before, by: edited.tether, at: coordinates, repeats: series(of: event) != nil,
        realign: wasRepeating && retimed)
    }
    reloadCalendars()
    revision += 1
  }

  private func replaceRule(of event: EKEvent, with rule: EKRecurrenceRule?) {
    for old in event.recurrenceRules ?? [] { event.removeRecurrenceRule(old) }
    if let rule { event.addRecurrenceRule(rule) }
  }

  /// Deletes `event`, or with `.futureEvents` the series from this
  /// occurrence on, and its tether once nothing of it is left.
  func delete(_ event: EKEvent, span: EKSpan) throws {
    let keys = SunTetherKeeper.keys(of: event)
    try eventStore.remove(event, span: series(of: event) != nil ? span : .thisEvent, commit: true)
    tethers.forget(keys)
    reloadCalendars()
    revision += 1
  }

  /// Ends the tether of an event deleted elsewhere, as the system's event
  /// view does, once nothing of it is left.
  func deleted(_ keys: Set<String>) {
    tethers.forget(keys)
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

/// A value handed to another thread although its type doesn't say it can
/// be: here the event store and a query of it, which Apple's documentation
/// for `events(matching:)` has run on a thread other than the main one.
private struct UncheckedSendable<Value>: @unchecked Sendable {
  let value: Value
}
