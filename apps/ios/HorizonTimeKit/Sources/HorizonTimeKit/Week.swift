import Foundation

// MARK: - Weeks of dates

extension CalendarDate {
  /// The day of the week, numbered as Foundation's Gregorian calendar numbers
  /// it: 1 for Sunday through 7 for Saturday. 1970-01-01 was a Thursday.
  public var weekday: Int {
    Self.mod(civilDays + 4, 7) + 1
  }

  /// The first date of the week holding this one, for weeks that begin on
  /// `firstWeekday`, numbered as `weekday` is (a `Calendar`'s own
  /// `firstWeekday`).
  public func startOfWeek(firstWeekday: Int) -> CalendarDate {
    adding(days: -Self.mod(weekday - firstWeekday, 7))
  }

  /// How many days this date comes after `other`: negative where it comes
  /// before.
  public func days(since other: CalendarDate) -> Int {
    civilDays - other.civilDays
  }

  /// `value` modulo `divisor`, never negative.
  private static func mod(_ value: Int, _ divisor: Int) -> Int {
    (value % divisor + divisor) % divisor
  }
}
