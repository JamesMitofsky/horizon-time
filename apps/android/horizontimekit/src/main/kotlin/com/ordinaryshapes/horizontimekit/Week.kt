package com.ordinaryshapes.horizontimekit

// Weeks of dates.

/**
 * The day of the week, numbered as `java.time.DayOfWeek` numbers it: 1 for
 * Monday through 7 for Sunday. 1970-01-01 was a Thursday.
 *
 * The iOS port numbers from Sunday, as Foundation does; this numbers as the
 * platform it runs on does, so it meets `WeekFields.firstDayOfWeek` directly.
 */
val CalendarDate.weekday: Int
  get() = Math.floorMod(civilDays + 3, 7) + 1

/**
 * The first date of the week holding this one, for weeks that begin on
 * `firstWeekday`, numbered as `weekday` is.
 */
fun CalendarDate.startOfWeek(firstWeekday: Int): CalendarDate =
  addingDays(-Math.floorMod(weekday - firstWeekday, 7))

/** How many days this date comes after `other`: negative where it comes before. */
fun CalendarDate.daysSince(other: CalendarDate): Int = civilDays - other.civilDays
