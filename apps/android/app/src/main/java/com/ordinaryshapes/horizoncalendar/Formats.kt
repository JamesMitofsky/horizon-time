package com.ordinaryshapes.horizoncalendar

import android.content.Context
import android.icu.text.DateIntervalFormat
import android.icu.text.MeasureFormat
import android.icu.util.DateInterval
import android.icu.util.Measure
import android.icu.util.MeasureUnit
import android.text.format.DateFormat
import com.ordinaryshapes.horizontimekit.CalendarDate
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * How clock times read: in the device's zone, its locale, and its choice of a
 * 12- or 24-hour clock, which Android keeps as a setting of its own that
 * java.time's localized styles don't follow. A value, so a model built for one
 * format is built again when it changes.
 */
data class TimeFormat(val zone: ZoneId, val locale: Locale, val is24Hour: Boolean) {
  private val formatter: DateTimeFormatter by lazy {
    val skeleton = if (is24Hour) "Hm" else "hm"
    DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, skeleton), locale).withZone(zone)
  }

  /** A clock time, e.g. `7:52 AM` or `19:52`. */
  fun clock(instant: Instant): String = formatter.format(instant)

  // Equality is the zone, locale and clock alone, not the formatter built from them.
  override fun equals(other: Any?): Boolean =
    other is TimeFormat && other.zone == zone && other.locale == locale && other.is24Hour == is24Hour

  override fun hashCode(): Int = (zone.hashCode() * 31 + locale.hashCode()) * 31 + is24Hour.hashCode()

  companion object {
    fun current(context: Context): TimeFormat =
      TimeFormat(
        if (DemoMode.isOn) DemoMode.zone else ZoneId.systemDefault(),
        Locale.getDefault(),
        if (DemoMode.isOn) false else DateFormat.is24HourFormat(context),
      )
  }
}

/** `date` at noon in `zone`, the instant to format it from: well clear of any midnight a change of offset could skip. */
fun CalendarDate.noon(zone: ZoneId): Instant = toLocalDate().atTime(LocalTime.NOON).atZone(zone).toInstant()

/** A date formatted from a skeleton, e.g. `MMMMd` for `October 11`, in the locale's own order. */
fun CalendarDate.formatted(skeleton: String, locale: Locale = Locale.getDefault()): String =
  DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, skeleton), locale).format(toLocalDate())

/**
 * The months a week falls in, e.g. `October 2026`, or the months either side
 * where it spans two, e.g. `Sep – Oct 2026`, as the locale writes a range.
 */
fun weekTitle(first: CalendarDate, last: CalendarDate, zone: ZoneId, locale: Locale = Locale.getDefault()): String {
  if (first.year == last.year && first.month == last.month) return first.formatted("MMMMy", locale)
  val interval = DateInterval(first.noon(zone).toEpochMilli(), last.noon(zone).toEpochMilli())
  return DateIntervalFormat.getInstance("yMMM", locale).format(interval)
}

/**
 * A length of time in hours and minutes, narrow, e.g. `11h 32m`, with zero
 * hours left out as Foundation's unit style leaves them out on iOS.
 */
fun hoursAndMinutes(totalMinutes: Long, width: MeasureFormat.FormatWidth = MeasureFormat.FormatWidth.NARROW): String {
  val format = MeasureFormat.getInstance(Locale.getDefault(), width)
  val hours = totalMinutes / 60
  val minutes = totalMinutes % 60
  return if (hours == 0L) format.formatMeasures(Measure(minutes, MeasureUnit.MINUTE))
  else if (minutes == 0L) format.formatMeasures(Measure(hours, MeasureUnit.HOUR))
  else format.formatMeasures(Measure(hours, MeasureUnit.HOUR), Measure(minutes, MeasureUnit.MINUTE))
}

/** A number of minutes, narrow, e.g. `20m`. */
fun minutesOnly(minutes: Long): String =
  MeasureFormat.getInstance(Locale.getDefault(), MeasureFormat.FormatWidth.NARROW)
    .formatMeasures(Measure(minutes, MeasureUnit.MINUTE))
