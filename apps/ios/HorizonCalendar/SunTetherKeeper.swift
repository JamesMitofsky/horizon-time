import EventKit
import Foundation
import HorizonTimeKit
import os

/// Keeps tethered events to the sun in the calendar itself, so every app
/// showing them, and every alert, has the right clock time.
///
/// A repeating event stays one series, with each occurrence ahead moved to
/// its own date's sun. EventKit detaches an occurrence saved on its own, so a
/// detached one has already been moved, by this or by the person, and is left
/// alone. A one-time event is moved again only when its date is changed.
///
/// Calendars say nothing when time passes, so `sync` runs whenever the app
/// comes forward or the calendar changes, and carries a repeat on a year past
/// that day.
@MainActor
final class SunTetherKeeper {
  /// How far ahead occurrences are moved.
  private static let reach: TimeInterval = 366 * 86_400

  private let eventStore: EKEventStore
  private let url: URL
  private var library: TetherLibrary
  /// False where the file is there and unreadable, so nothing saves over it.
  private let writable: Bool
  private let log = Logger(subsystem: "com.ordinaryshapes.horizoncalendar", category: "tether")

  init(
    eventStore: EKEventStore,
    url: URL = URL.applicationSupportDirectory.appending(path: "sun-tethers.json")
  ) {
    self.eventStore = eventStore
    self.url = url
    do {
      library = try TetherLibrary.load(from: url)
      writable = true
    } catch {
      library = TetherLibrary()
      writable = false
    }
  }

  /// Tethers a saved event, and moves its repeats if it has any.
  func tether(_ event: EKEvent, by tether: SunTether, at coordinates: HorizonCoordinates) {
    guard
      let tethered = TetheredEvent(
        keys: Self.keys(of: event), repeats: event.hasRecurrenceRules, start: event.startDate,
        tether: tether, coordinates: coordinates)
    else { return }
    library.keep(tethered)
    save()
    sync()
  }

  /// What `event` is kept to, nil where it's kept to the clock.
  func tethered(to event: EKEvent) -> TetheredEvent? {
    library.event(matching: Self.keys(of: event))
  }

  /// Keeps an event the person has just edited to `tether`, read at
  /// `coordinates`, from its new start: they chose that time, so it's the
  /// new anchor. `before` is the identifiers it had before saving. Where
  /// they're gone, the edit split a series and `event` is the part from the
  /// occurrence edited on, so what the earlier part was kept to stays.
  /// Otherwise it replaces the old tether, or with none ends it.
  ///
  /// `repeats` says whether it's now an occurrence of a series, which a
  /// detached one can't say for itself. With `realign`, for a change to a
  /// series' time or what it's tied to, every occurrence from `event` on is
  /// moved to match, as `realign(from:)` says.
  func retether(
    _ event: EKEvent, before: Set<String>, by tether: SunTether?, at coordinates: HorizonCoordinates,
    repeats: Bool, realign: Bool
  ) {
    let keys = Self.keys(of: event)
    if let tether {
      guard
        let tethered = TetheredEvent(
          keys: keys, repeats: repeats, start: event.startDate, tether: tether,
          coordinates: coordinates)
      else { return }
      library.keep(tethered)
      save()
    } else if !keys.isDisjoint(with: before) {
      library.remove(before.union(keys))
      save()
    }
    if realign, repeats { self.realign(from: event) }
    sync()
  }

  /// Moves every occurrence of `event`'s series after it to its own date's
  /// time: the sun's, where the series is tethered, or else the clock time
  /// `event` starts at. Detached occurrences too, which `sync` never moves:
  /// each one the app kept to the old time is one, so a change "for future
  /// events" overrides them, as it does one the person moved, the way
  /// Calendar's own does.
  private func realign(from event: EKEvent) {
    let keys = Self.keys(of: event)
    let tethered = library.event(matching: keys)
    var calendar = Calendar.current
    if let timeZone = event.timeZone { calendar.timeZone = timeZone }
    let clock = calendar.dateComponents([.hour, .minute, .second], from: event.startDate)
    let predicate = eventStore.predicateForEvents(
      withStart: event.startDate.addingTimeInterval(60),
      end: max(.now, event.startDate).addingTimeInterval(Self.reach), calendars: [event.calendar])
    // A detached occurrence holds no rule, so it's told by its keys alone.
    let occurrences = eventStore.events(matching: predicate).filter {
      ($0.hasRecurrenceRules || $0.isDetached) && !$0.isAllDay
        && !Self.keys(of: $0).isDisjoint(with: keys)
    }
    var moved = false
    for occurrence in occurrences.sorted(by: { $0.startDate > $1.startDate }) {
      // Its place in the series, which a move doesn't change.
      let slot: Date = occurrence.occurrenceDate ?? occurrence.startDate
      let target: Date?
      if let tethered {
        target = tethered.sunStart(onDateOf: slot, calendar: calendar)
      } else {
        var parts = calendar.dateComponents([.year, .month, .day], from: slot)
        (parts.hour, parts.minute, parts.second) = (clock.hour, clock.minute, clock.second)
        target = calendar.date(from: parts)
      }
      // To the second, unlike `sync`: the person asked for this time, and an
      // occurrence left seconds short of a minute reads a minute early.
      guard let target, abs(target.timeIntervalSince(occurrence.startDate)) >= 1 else { continue }
      if move(occurrence, to: target) { moved = true }
    }
    do { if moved { try eventStore.commit() } } catch {
      log.error("Couldn't realign a series: \(error)")
      eventStore.reset()
    }
  }

  /// Ends the tether of an event that has been deleted, once nothing of it
  /// is left: deleting one occurrence, or those from a later one on, leaves
  /// the rest of the series kept to the sun.
  func forget(_ keys: Set<String>) {
    guard library.event(matching: keys) != nil, find(keys) == nil else { return }
    library.remove(keys)
    save()
  }

  func sync(now: Date = .now) {
    guard writable, !library.events.isEmpty else { return }
    let before = library
    var moved = false
    for index in library.events.indices where !library.events[index].repeats {
      if syncOnce(at: index) { moved = true }
    }
    if syncRepeats(now: now) { moved = true }
    do { if moved { try eventStore.commit() } } catch {
      // Nothing reached the calendar, so remember nothing as done.
      log.error("Couldn't move tethered events: \(error)")
      eventStore.reset()
      library = before
    }
    if library != before { save() }
  }

  /// Whether it moved the event.
  private func syncOnce(at index: Int) -> Bool {
    var tethered = library.events[index]
    guard let event = find(tethered.keys) else { return false }
    var moved = false
    let calendar = Calendar.current
    if event.hasRecurrenceRules {
      // Given a repeat since: from here on it's a series from its first.
      tethered.repeats = true
      tethered.recapture(at: event.startDate)
    } else {
      switch tethered.change(startingAt: event.startDate, calendar: calendar) {
      case .none:
        return false
      case .recapture:
        tethered.recapture(at: event.startDate)
      case .retime(let sunStart):
        let found: Date = event.startDate
        guard move(event, to: sunStart) else { return false }
        tethered.moved(to: sunStart, onDateOf: found, calendar: calendar)
        moved = true
      }
    }
    library.events[index] = tethered
    return moved
  }

  /// Whether it moved any occurrence.
  private func syncRepeats(now: Date) -> Bool {
    let repeating = library.events.filter(\.repeats)
    guard let first = repeating.map(\.start).min() else { return false }
    // A series begun in the past is moved from now on: what's been stays.
    let from = max(first.addingTimeInterval(-86_400), now.addingTimeInterval(-86_400))
    let latest = repeating.map(\.start).max()!
    let to = max(now, latest).addingTimeInterval(Self.reach)
    let predicate = eventStore.predicateForEvents(withStart: from, end: to, calendars: nil)
    let occurrences = eventStore.events(matching: predicate)
      .filter { $0.hasRecurrenceRules && !$0.isDetached && !$0.isAllDay }

    var moved = false
    // Latest first, so moving one never renumbers those still to be moved.
    for event in occurrences.sorted(by: { $0.startDate > $1.startDate }) {
      let keys = Self.keys(of: event)
      guard let tethered = repeating.first(where: { !$0.keys.isDisjoint(with: keys) }) else { continue }
      var calendar = Calendar.current
      if let timeZone = event.timeZone { calendar.timeZone = timeZone }
      // An undetached occurrence at another time means the whole series was
      // given a new one, which isn't this app's to undo.
      guard event.startDate >= tethered.start.addingTimeInterval(-60),
        tethered.isAtSameTime(event.startDate, calendar: calendar),
        let sunStart = tethered.sunStart(onDateOf: event.startDate, calendar: calendar),
        abs(sunStart.timeIntervalSince(event.startDate)) >= 60
      else { continue }
      if move(event, to: sunStart) { moved = true }
    }
    return moved
  }

  /// Moves this event or occurrence alone, uncommitted.
  private func move(_ event: EKEvent, to start: Date) -> Bool {
    guard event.calendar.allowsContentModifications else { return false }
    let duration = event.endDate.timeIntervalSince(event.startDate)
    event.startDate = start
    event.endDate = start.addingTimeInterval(duration)
    do {
      try eventStore.save(event, span: .thisEvent, commit: false)
      return true
    } catch {
      log.error("Couldn't move a tethered event: \(error)")
      event.reset()
      return false
    }
  }

  private func find(_ keys: Set<String>) -> EKEvent? {
    for key in keys {
      if let event = eventStore.calendarItem(withIdentifier: key) as? EKEvent { return event }
      if let event = eventStore.calendarItems(withExternalIdentifier: key).first as? EKEvent { return event }
      if let event = eventStore.event(withIdentifier: key) { return event }
    }
    return nil
  }

  /// A server can give an event new identifiers when it first syncs, so
  /// every one it has is kept.
  static func keys(of event: EKEvent) -> Set<String> {
    let identifiers: [String?] = [
      event.calendarItemIdentifier, event.calendarItemExternalIdentifier, event.eventIdentifier,
    ]
    return Set(identifiers.compactMap { $0 }.filter { !$0.isEmpty }.map(TetheredEvent.key))
  }

  private func save() {
    guard writable else { return }
    do { try library.save(to: url) } catch { log.error("Couldn't save tethers: \(error)") }
  }
}
