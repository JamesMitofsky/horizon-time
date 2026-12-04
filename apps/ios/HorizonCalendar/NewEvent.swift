import EventKit
import Foundation
import HorizonTimeKit

/// What the person has entered for a new event, before it's saved.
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

/// How often a new event comes round.
enum EventRepeat: CaseIterable {
  case never, daily, weekly, fortnightly, monthly, yearly

  var name: String {
    switch self {
    case .never: "Never"
    case .daily: "Every Day"
    case .weekly: "Every Week"
    case .fortnightly: "Every 2 Weeks"
    case .monthly: "Every Month"
    case .yearly: "Every Year"
    }
  }

  /// The rule that repeats it, through the whole of `lastDay` where there is
  /// one; nil for an event that doesn't repeat.
  func rule(through lastDay: Date?, calendar: Calendar) -> EKRecurrenceRule? {
    let every: (EKRecurrenceFrequency, Int)? =
      switch self {
      case .never: nil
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

/// When a new event reminds the person of itself.
enum EventAlert: CaseIterable {
  case none, atStart, fiveMinutes, tenMinutes, quarterHour, halfHour, hour, twoHours, day, twoDays, week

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
    }
  }

  /// Seconds from the start to the alert, nil for no alert.
  var offset: TimeInterval? {
    let minutes: Double? =
      switch self {
      case .none: nil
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
