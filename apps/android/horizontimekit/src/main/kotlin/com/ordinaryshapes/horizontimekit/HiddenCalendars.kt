package com.ordinaryshapes.horizontimekit

/**
 * What identifies a calendar for the picker, taken from the calendar
 * provider's `Calendars` table by the app.
 */
data class CalendarKey(
  /** The calendar's row `_ID`. */
  val id: String,
  /** The account it syncs through: its type and name, e.g. `com.google:me@example.com`. */
  val sourceID: String,
  val title: String,
)

/**
 * The calendars the person has hidden, kept as a list of hidden ones rather
 * than visible ones, so a calendar added later shows up without anyone having
 * to find the picker.
 *
 * A calendar's row can be deleted and inserted again with a new `_ID` when its
 * account is removed and added back, or its sync adapter rebuilds it, which
 * would quietly unhide it. So a calendar also counts as hidden when its
 * account and title match a hidden one, as on iOS. The cost is that two
 * calendars sharing a title in one account hide and show together.
 */
class HiddenCalendars(keys: Set<CalendarKey> = emptySet()) {
  val keys: Set<CalendarKey> = keys.toSet()

  operator fun contains(calendar: CalendarKey): Boolean = keys.any { it.matches(calendar) }

  /** A copy with `calendar` hidden or shown. */
  fun settingHidden(hidden: Boolean, calendar: CalendarKey): HiddenCalendars =
    if (hidden) HiddenCalendars(keys + calendar)
    else HiddenCalendars(keys.filterNot { it.matches(calendar) }.toSet())

  private fun CalendarKey.matches(other: CalendarKey): Boolean =
    id == other.id || (sourceID == other.sourceID && title == other.title)

  override fun equals(other: Any?): Boolean = other is HiddenCalendars && other.keys == keys

  override fun hashCode(): Int = keys.hashCode()

  override fun toString(): String = "HiddenCalendars($keys)"
}
