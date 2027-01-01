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
  /// Bumped when the device's time zone or locale changes, such as its
  /// 12- or 24-hour clock, so whatever shows clock times reads them again.
  private(set) var clockRevision = 0
  private(set) var hidden: HiddenCalendars

  @ObservationIgnored private let eventStore = EKEventStore()
  @ObservationIgnored private let defaults: UserDefaults
  @ObservationIgnored private let tethers: SunTetherKeeper
  @ObservationIgnored private var pendingReload: Task<Void, Never>?
  @ObservationIgnored private var pendingTetherSync: Task<Void, Never>?
  @ObservationIgnored private var tetherSyncDeadline: ContinuousClock.Instant?

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    hidden = HiddenCalendars.load(from: defaults)
    access = Self.currentAccess()
    tethers = SunTetherKeeper(eventStore: eventStore)
    if access == .granted { reloadCalendars() }
    scheduleTetherSync()

    // The store lives as long as the app, so the observers are never removed.
    _ = NotificationCenter.default.addObserver(
      forName: .EKEventStoreChanged, object: eventStore, queue: .main
    ) { [weak self] _ in
      MainActor.assumeIsolated { self?.storeChanged() }
    }
    let clockChanges = [
      NSNotification.Name.NSSystemTimeZoneDidChange, NSLocale.currentLocaleDidChangeNotification,
    ]
    for name in clockChanges {
      _ = NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) {
        [weak self] _ in
        MainActor.assumeIsolated { self?.clockChanged() }
      }
    }
  }

  func requestAccess() async {
    _ = try? await eventStore.requestFullAccessToEvents()
    refreshAccess()
  }

  /// Moves tethered events that need it, `delay` from now: after a change,
  /// and whenever the app comes forward, as repeats are carried further
  /// ahead with time. Calls closer together than `delay` make one sync: the
  /// calendar says it changed several times over for one change, once more
  /// for each of the sync's own moves, and again as a server echoes them.
  /// A sync already waiting longer than `delay` keeps its wait, so a save's
  /// own notification doesn't bring forward what it put off.
  func scheduleTetherSync(after delay: Duration = .milliseconds(500)) {
    let now = ContinuousClock.now
    let deadline = max(tetherSyncDeadline ?? now, now + delay)
    tetherSyncDeadline = deadline
    pendingTetherSync?.cancel()
    pendingTetherSync = Task { [weak self] in
      try? await Task.sleep(until: deadline, clock: .continuous)
      guard !Task.isCancelled else { return }
      self?.syncTethers()
    }
  }

  private func syncTethers() {
    pendingTetherSync = nil
    tetherSyncDeadline = nil
    guard access == .granted else { return }
    tethers.sync()
  }

  /// Whether events can be kept to the sun: false only where the file
  /// that keeps them can't be read or set aside.
  var canTether: Bool { tethers.isAvailable }

  /// Picks up a permission changed in Settings while the app was away.
  func refreshAccess() {
    let current = Self.currentAccess()
    guard current != access else { return }
    access = current
    if access == .granted {
      reloadCalendars()
      scheduleTetherSync()
    }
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
    if let tether = new.tether {
      tethers.tether(event, by: tether, at: coordinates)
      scheduleTetherSync(after: Self.afterSheet)
    }
    // Reloads the timelines now, without waiting for the store's notification.
    reloadCalendars()
    revision += 1
  }

  /// How long a save waits to move what it tethered: until the sheet it
  /// came from has gone, since a daily repeat's year of moves holds up the
  /// main thread for a moment.
  private static let afterSheet: Duration = .milliseconds(600)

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

  /// What `event` is tied to, nil where it's kept to the clock. An event
  /// with attendees is never moved (`SunTetherKeeper.move`), so it reads as
  /// on the clock, and saving it from the sheet ends any tether it had.
  func tether(of event: EKEvent) -> TetheredEvent? {
    event.hasAttendees ? nil : tethers.tethered(to: event)
  }

  /// A change that was saved, all but its repeat, which couldn't be
  /// rewritten for the part of the series split off at the occurrence.
  struct RepeatNotChanged: LocalizedError {
    let underlying: Error
    var errorDescription: String? {
      "Your other changes were saved, but the repeat couldn’t be changed. \(underlying.localizedDescription)"
    }
  }

  /// Saves the person's changes to `event`, from `original`, as the sheet
  /// opened, to `edited`. Only what was changed is written, so a repeat or
  /// alerts the sheet can't show stay as they were. `span` is
  /// `.thisEvent` for one occurrence of a repeat alone, which is then left
  /// where it's put; otherwise the event, or the series from this
  /// occurrence on, is kept to the sun as `edited` says.
  ///
  /// Throws `RepeatNotChanged` where everything was saved but the repeat of
  /// a series split at the occurrence: the rest is in the calendar by then,
  /// so it's kept to the sun and shown all the same.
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
    var ruleFailure: Error?
    if rewritesRule, event.isDetached, let split = series(of: event) {
      replaceRule(of: split, with: newRule)
      do {
        try eventStore.save(split, span: .futureEvents, commit: true)
      } catch {
        split.reset()
        ruleFailure = error
      }
    }
    if span == .futureEvents || !wasRepeating {
      let retimed =
        edited.start != original.start || edited.tether != original.tether || repeatChanged
      tethers.retether(
        event, before: before, by: edited.tether, at: coordinates, repeats: series(of: event) != nil,
        realign: wasRepeating && retimed)
      scheduleTetherSync(after: Self.afterSheet)
    }
    reloadCalendars()
    revision += 1
    if let ruleFailure { throw RepeatNotChanged(underlying: ruleFailure) }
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

  /// One change in the calendar can be told several times over, so the
  /// timelines read it again once it's quiet for a moment, and then the
  /// tethers are kept. An event deleted in another app is let go there.
  private func storeChanged() {
    pendingReload?.cancel()
    pendingReload = Task { [weak self] in
      try? await Task.sleep(for: .milliseconds(150))
      guard !Task.isCancelled, let self else { return }
      pendingReload = nil
      reloadCalendars()
      revision += 1
    }
    scheduleTetherSync()
  }

  private func clockChanged() {
    // `TimeZone.current` keeps the zone it first read until told.
    NSTimeZone.resetSystemTimeZone()
    clockRevision += 1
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
