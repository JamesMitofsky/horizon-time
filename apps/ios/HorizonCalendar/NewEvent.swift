import EventKit
import Foundation
import HorizonTimeKit

/// What the person has entered for an event, before it's saved: a new one,
/// or one already in the calendar opened for editing.
struct NewEvent: Equatable {
  var title = ""
  var location = ""
  var notes = ""
  var start: Date
  var end: Date
  /// The identifier of the calendar it goes in.
  var calendarID: String?
  var repeats = EventRepeat.never
  /// The last day it repeats on, nil to repeat without end.
  var repeatsThrough: Date?
  var alert = EventAlert.none
  /// What holds when it repeats or moves to another date, nil for the clock
  /// time. The sun unless the person says otherwise.
  var tether: SunTether? = .nearestMark
}

extension NewEvent {
  /// An event in the calendar as the sheet shows it, with `tether`, what it
  /// is tied to (nil for the clock), and its repeat read from `series`, the
  /// event holding the rule of the series it's an occurrence of, if any. A
  /// repeat or alert the sheet has no choice for reads as `custom`, which
  /// saving leaves as it is.
  init(editing event: EKEvent, series: EKEvent?, tether: SunTether?, calendar: Calendar) {
    title = event.title ?? ""
    location = event.location ?? ""
    notes = event.notes ?? ""
    start = event.startDate
    end = event.endDate
    calendarID = event.calendar?.calendarIdentifier
    (repeats, repeatsThrough) = EventRepeat.of(series, starting: event.startDate, calendar: calendar)
    alert = EventAlert(event.alarms ?? [])
    self.tether = tether
  }
}

/// How often an event comes round.
enum EventRepeat: CaseIterable {
  case never, daily, weekly, fortnightly, monthly, yearly
  /// A rule the sheet has no choice for, from another app: kept as it is.
  case custom

  /// What the sheet offers: every case, and `custom` only where it's
  /// `current`, so it can't be chosen for an event that doesn't have it.
  static func choices(keeping current: EventRepeat) -> [EventRepeat] {
    allCases.filter { $0 != .custom || current == .custom }
  }

  /// How `series`, the event holding a series' rule, repeats, and the last
  /// day it does; `never` for none. More than one rule is `custom`. An
  /// occurrence starting at `start` stands in for a series that's missing.
  static func of(
    _ series: EKEvent?, starting start: Date, calendar: Calendar
  ) -> (EventRepeat, lastDay: Date?) {
    let rules = series?.recurrenceRules ?? []
    if rules.count > 1 { return (.custom, nil) }
    let kind = EventRepeat(rules.first, starting: series?.startDate ?? start, calendar: calendar)
    return (kind, kind == .custom ? nil : rules.first?.recurrenceEnd?.endDate)
  }

  /// What `rule` is, for an event starting at `start`: `custom` for
  /// anything but a plain every so often, ending on a day or never. The days
  /// a server spells out for a plain repeat, such as the start's weekday for
  /// a weekly one, are still plain.
  init(_ rule: EKRecurrenceRule?, starting start: Date, calendar: Calendar) {
    guard let rule else {
      self = .never
      return
    }
    let parts = calendar.dateComponents([.weekday, .day, .month], from: start)
    let weekdays = rule.daysOfTheWeek ?? []
    let monthDays = (rule.daysOfTheMonth ?? []).map(\.intValue)
    let months = (rule.monthsOfTheYear ?? []).map(\.intValue)
    let onStartWeekday =
      weekdays.isEmpty
      || (weekdays.count == 1 && weekdays[0].weekNumber == 0
        && weekdays[0].dayOfTheWeek.rawValue == parts.weekday)
    let onStartDay = monthDays.isEmpty || monthDays == [parts.day!]
    let inStartMonth = months.isEmpty || months == [parts.month!]
    let plain =
      (rule.recurrenceEnd?.occurrenceCount ?? 0) == 0
      && rule.daysOfTheYear == nil && rule.weeksOfTheYear == nil && rule.setPositions == nil
    let kind: EventRepeat? =
      switch (rule.frequency, rule.interval) {
      case (.daily, 1) where weekdays.isEmpty && monthDays.isEmpty && months.isEmpty: .daily
      case (.weekly, 1) where onStartWeekday && monthDays.isEmpty && months.isEmpty: .weekly
      case (.weekly, 2) where onStartWeekday && monthDays.isEmpty && months.isEmpty: .fortnightly
      case (.monthly, 1) where weekdays.isEmpty && onStartDay && months.isEmpty: .monthly
      case (.yearly, 1) where weekdays.isEmpty && onStartDay && inStartMonth: .yearly
      default: nil
      }
    self = plain ? kind ?? .custom : .custom
  }

  var name: String {
    switch self {
    case .never: "Never"
    case .daily: "Every Day"
    case .weekly: "Every Week"
    case .fortnightly: "Every 2 Weeks"
    case .monthly: "Every Month"
    case .yearly: "Every Year"
    case .custom: "Custom"
    }
  }

  /// The rule that repeats it, through the whole of `lastDay` where there is
  /// one; nil for an event that doesn't repeat, and for `custom`, which
  /// isn't made here.
  func rule(through lastDay: Date?, calendar: Calendar) -> EKRecurrenceRule? {
    let every: (EKRecurrenceFrequency, Int)? =
      switch self {
      case .never, .custom: nil
      case .daily: (.daily, 1)
      case .weekly: (.weekly, 1)
      case .fortnightly: (.weekly, 2)
      case .monthly: (.monthly, 1)
      case .yearly: (.yearly, 1)
      }
    guard let (frequency, interval) = every else { return nil }
    let end = lastDay.flatMap { calendar.dateInterval(of: .day, for: $0) }
      .map { EKRecurrenceEnd(end: $0.end.addingTimeInterval(-1)) }
    return EKRecurrenceRule(recurrenceWith: frequency, interval: interval, end: end)
  }
}

/// When an event reminds the person of itself.
enum EventAlert: CaseIterable {
  case none, atStart, fiveMinutes, tenMinutes, quarterHour, halfHour, hour, twoHours, day, twoDays, week
  /// Alerts the sheet has no choice for, such as two of them or one at a
  /// set date: kept as they are.
  case custom

  /// As `EventRepeat.choices(keeping:)`.
  static func choices(keeping current: EventAlert) -> [EventAlert] {
    allCases.filter { $0 != .custom || current == .custom }
  }

  /// What an event's `alarms` are.
  init(_ alarms: [EKAlarm]) {
    guard let alarm = alarms.first else {
      self = .none
      return
    }
    let match =
      alarms.count == 1 && alarm.absoluteDate == nil
      ? Self.allCases.first { $0.offset == alarm.relativeOffset } : nil
    self = match ?? .custom
  }

  var name: String {
    switch self {
    case .none: "None"
    case .atStart: "At time of event"
    case .fiveMinutes: "5 minutes before"
    case .tenMinutes: "10 minutes before"
    case .quarterHour: "15 minutes before"
    case .halfHour: "30 minutes before"
    case .hour: "1 hour before"
    case .twoHours: "2 hours before"
    case .day: "1 day before"
    case .twoDays: "2 days before"
    case .week: "1 week before"
    case .custom: "Custom"
    }
  }

  /// Seconds from the start to the alert, nil for no alert and for
  /// `custom`.
  var offset: TimeInterval? {
    let minutes: Double? =
      switch self {
      case .none, .custom: nil
      case .atStart: 0
      case .fiveMinutes: 5
      case .tenMinutes: 10
      case .quarterHour: 15
      case .halfHour: 30
      case .hour: 60
      case .twoHours: 120
      case .day: 24 * 60
      case .twoDays: 2 * 24 * 60
      case .week: 7 * 24 * 60
      }
    return minutes.map { -$0 * 60 }
  }
}
