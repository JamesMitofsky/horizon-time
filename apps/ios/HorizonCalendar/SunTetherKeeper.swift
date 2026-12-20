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
/// that day. Tethering or retethering only records what's kept: the moves
/// wait for the next `sync`, which the store runs a moment later, so a sheet
/// can close before a year of occurrences is written.
///
/// What's kept stays small, since every one-time event is looked up on each
/// sync: one is let go a while after it's past (`TetheredEvent.settling`),
/// and one, or a series, is let go once it's gone from a calendar that's
/// still there. An event in a calendar that isn't there, such as one in an
/// account turned off in Settings, is kept for when it's back.
@MainActor
final class SunTetherKeeper {
  /// How far ahead occurrences are moved.
  private static let reach: TimeInterval = 366 * 86_400

  private let eventStore: EKEventStore
  private let url: URL
  private var library: TetherLibrary
  /// False only where the file is there, unreadable, and couldn't be moved
  /// aside either, so nothing saves over it. Nothing is tethered then, and
  /// the event sheet doesn't offer it.
  let isAvailable: Bool
  /// Events whose series is to be realigned by the next `sync`, as
  /// `retether` asked.
  private var realigning: [EKEvent] = []
  private let log = Logger(subsystem: "com.ordinaryshapes.horizoncalendar", category: "tether")

  init(
    eventStore: EKEventStore,
    url: URL = URL.applicationSupportDirectory.appending(path: "sun-tethers.json")
  ) {
    self.eventStore = eventStore
    self.url = url
    var aside: URL?
    var failure: Error?
    do {
      let read = try TetherLibrary.loadSettingAside(from: url)
      library = read.library
      aside = read.setAside
      isAvailable = true
    } catch {
      library = TetherLibrary()
      isAvailable = false
      failure = error
    }
    if let aside {
      // What it held is lost to the app, so events it kept stay at the
      // clock times they were last moved to. The file is kept for a look.
      log.error(
        "Moved an unreadable tether file aside, to \(aside.lastPathComponent, privacy: .public)")
    }
    if let failure { log.error("Couldn't read or move aside the tether file: \(failure)") }
  }

  /// Tethers a saved event. Its repeats, if it has any, are moved by the
  /// next `sync`.
  func tether(_ event: EKEvent, by tether: SunTether, at coordinates: HorizonCoordinates) {
    guard isAvailable,
      let tethered = TetheredEvent(
        keys: Self.keys(of: event), repeats: event.hasRecurrenceRules, start: event.startDate,
        tether: tether, coordinates: coordinates, calendar: event.calendar?.calendarIdentifier)
    else { return }
    library.keep(tethered)
    save()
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
  /// moved to match, as `realign(from:)` says, by the next `sync`.
  func retether(
    _ event: EKEvent, before: Set<String>, by tether: SunTether?, at coordinates: HorizonCoordinates,
    repeats: Bool, realign: Bool
  ) {
    guard isAvailable else { return }
    let keys = Self.keys(of: event)
    if let tether {
      guard
        let tethered = TetheredEvent(
          keys: keys, repeats: repeats, start: event.startDate, tether: tether,
          coordinates: coordinates, calendar: event.calendar?.calendarIdentifier)
      else { return }
      library.keep(tethered)
      save()
    } else if !keys.isDisjoint(with: before) {
      library.remove(before.union(keys))
      save()
    }
    if realign, repeats { realigning.append(event) }
  }

  /// Moves every occurrence of `event`'s series after it to its own date's
  /// time: the sun's, where the series is tethered, or else the clock time
  /// `event` starts at. Detached occurrences too, which `sync` never moves:
  /// each one the app kept to the old time is one, so a change "for future
  /// events" overrides them, as it does one the person moved, the way
  /// Calendar's own does.
  private func realign(from event: EKEvent) {
    guard let eventCalendar = event.calendar else { return }
    let keys = Self.keys(of: event)
    let tethered = library.event(matching: keys)
    var calendar = Calendar.current
    if let timeZone = event.timeZone { calendar.timeZone = timeZone }
    let clock = calendar.dateComponents([.hour, .minute, .second], from: event.startDate)
    let predicate = eventStore.predicateForEvents(
      withStart: event.startDate.addingTimeInterval(60),
      end: max(.now, event.startDate).addingTimeInterval(Self.reach), calendars: [eventCalendar])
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
    guard isAvailable else { return }
    let pending = realigning
    realigning = []
    // Before the rest, so `syncRepeats` finds each occurrence where it's
    // been put. Each commits on its own.
    for event in pending { realign(from: event) }
    guard !library.events.isEmpty else { return }
    let before = library
    library.removeSettled(asOf: now)
    var moved = false
    var gone: [Set<String>] = []
    for index in library.events.indices where !library.events[index].repeats {
      switch syncOnce(at: index) {
      case .unchanged: break
      case .moved: moved = true
      case .gone: gone.append(library.events[index].keys)
      }
    }
    let repeats = syncRepeats(now: now)
    if repeats.moved { moved = true }
    gone += repeats.gone
    for keys in gone { library.remove(keys) }
    do { if moved { try eventStore.commit() } } catch {
      // Nothing reached the calendar, so remember nothing as done.
      log.error("Couldn't move tethered events: \(error)")
      eventStore.reset()
      library = before
    }
    if library != before { save() }
  }

  private enum Outcome {
    case unchanged, moved
    /// Deleted from a calendar that's still there.
    case gone
  }

  private func syncOnce(at index: Int) -> Outcome {
    var tethered = library.events[index]
    guard let event = find(tethered.keys) else { return isGone(tethered) ? .gone : .unchanged }
    if let calendar = event.calendar { tethered.calendar = calendar.calendarIdentifier }
    var outcome = Outcome.unchanged
    let calendar = Calendar.current
    if event.hasRecurrenceRules {
      // Given a repeat since: from here on it's a series from its first.
      tethered.repeats = true
      tethered.recapture(at: event.startDate)
    } else {
      switch tethered.change(startingAt: event.startDate, calendar: calendar) {
      case .none:
        break
      case .recapture:
        tethered.recapture(at: event.startDate)
      case .retime(let sunStart):
        let found: Date = event.startDate
        if move(event, to: sunStart) {
          tethered.moved(to: sunStart, onDateOf: found, calendar: calendar)
          outcome = .moved
        }
      }
    }
    library.events[index] = tethered
    return outcome
  }

  /// Whether it moved any occurrence, and the keys of every series that's
  /// gone or ended.
  private func syncRepeats(now: Date) -> (moved: Bool, gone: [Set<String>]) {
    // A series not yet known to be in a calendar is looked for once, so the
    // fetch below can be kept to the calendars that hold one.
    for index in library.events.indices
    where library.events[index].repeats && library.events[index].calendar == nil {
      if let calendar = find(library.events[index].keys)?.calendar {
        library.events[index].calendar = calendar.calendarIdentifier
      }
    }
    let repeating = library.events.filter(\.repeats)
    guard let first = repeating.map(\.start).min() else { return (false, []) }
    let calendars = Set(repeating.compactMap(\.calendar)).compactMap {
      eventStore.calendar(withIdentifier: $0)
    }
    var seen = Set<Int>()
    var moved = false
    // An empty list would read as every calendar.
    if !calendars.isEmpty {
      // A series begun in the past is moved from now on: what's been stays.
      let from = max(first.addingTimeInterval(-86_400), now.addingTimeInterval(-86_400))
      let latest = repeating.map(\.start).max()!
      let to = max(now, latest).addingTimeInterval(Self.reach)
      let predicate = eventStore.predicateForEvents(withStart: from, end: to, calendars: calendars)
      let occurrences = eventStore.events(matching: predicate).filter { !$0.isAllDay }

      // Latest first, so moving one never renumbers those still to be moved.
      for event in occurrences.sorted(by: { $0.startDate > $1.startDate }) {
        let keys = Self.keys(of: event)
        guard let index = repeating.firstIndex(where: { !$0.keys.isDisjoint(with: keys) }) else {
          continue
        }
        // Detached occurrences too: they show the series is still there.
        seen.insert(index)
        guard event.hasRecurrenceRules, !event.isDetached else { continue }
        let tethered = repeating[index]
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
    }

    // A series with nothing in reach is looked for on its own: it may come
    // round less often than that, or have moved to another calendar. One
    // that's ended, such as the earlier part of a series split at an
    // occurrence, is let go as a past one-time event is.
    var gone: [Set<String>] = []
    for (index, tethered) in repeating.enumerated() where !seen.contains(index) {
      if let event = find(tethered.keys) {
        if Self.hasEnded(event, asOf: now) {
          gone.append(tethered.keys)
        } else if let calendar = event.calendar,
          let kept = library.events.firstIndex(where: { $0.keys == tethered.keys })
        {
          library.events[kept].calendar = calendar.calendarIdentifier
        }
      } else if isGone(tethered) {
        gone.append(tethered.keys)
      }
    }
    return (moved, gone)
  }

  /// Whether every rule of `event` ended more than `TetheredEvent.settling`
  /// before `now`. A rule ending after a count of occurrences can't be told
  /// without reading them, so isn't taken to have ended.
  private static func hasEnded(_ event: EKEvent, asOf now: Date) -> Bool {
    guard let rules = event.recurrenceRules, !rules.isEmpty else { return false }
    let settled = now.addingTimeInterval(-TetheredEvent.settling)
    return rules.allSatisfy { rule in rule.recurrenceEnd?.endDate.map { $0 < settled } ?? false }
  }

  /// Whether an event that can't be found was deleted, rather than being in
  /// a calendar that isn't there for now. One whose calendar isn't known
  /// can't be told, so is never taken to be gone.
  private func isGone(_ tethered: TetheredEvent) -> Bool {
    guard let calendar = tethered.calendar else { return false }
    return eventStore.calendar(withIdentifier: calendar) != nil
  }

  /// Moves this event or occurrence alone, uncommitted.
  ///
  /// An event with attendees is never moved: each move would send them an
  /// update, one per occurrence for a repeat, and fails where the person
  /// isn't its organizer. The store doesn't tether them, and this covers one
  /// given attendees since.
  private func move(_ event: EKEvent, to start: Date) -> Bool {
    guard event.calendar?.allowsContentModifications == true, !event.hasAttendees else {
      return false
    }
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
    guard isAvailable else { return }
    do { try library.save(to: url) } catch { log.error("Couldn't save tethers: \(error)") }
  }
}
