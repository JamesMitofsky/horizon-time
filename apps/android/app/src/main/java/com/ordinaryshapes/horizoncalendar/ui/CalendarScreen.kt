package com.ordinaryshapes.horizoncalendar.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.edit
import com.ordinaryshapes.horizoncalendar.CalendarEvent
import com.ordinaryshapes.horizoncalendar.TimeFormat
import com.ordinaryshapes.horizontimekit.CalendarDate
import com.ordinaryshapes.horizontimekit.Day
import com.ordinaryshapes.horizontimekit.DayAlignment
import com.ordinaryshapes.horizontimekit.DayFrame
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * The calendar, a day at a time or a week at a time, each running from the
 * middle of one night to the middle of the next, paged sideways with a swipe.
 */
@Composable
fun CalendarScreen(
  coordinates: HorizonCoordinates,
  onSettings: () -> Unit,
  onSelect: (CalendarEvent) -> Unit,
) {
  val context = LocalContext.current
  val now = rememberMinute()
  // Read with each minute, so a change of zone or of the 12/24-hour clock
  // reaches the timelines within one.
  val zone = remember(now) { if (com.ordinaryshapes.horizoncalendar.DemoMode.isOn) com.ordinaryshapes.horizoncalendar.DemoMode.zone else ZoneId.systemDefault() }
  val format = remember(now) { TimeFormat.current(context) }
  // The current day, which rolls over in the middle of the night rather than
  // at midnight.
  val today = remember(now, coordinates, zone) { Day.dateOnTimelineAt(now, coordinates, zone) }

  var span by remember { mutableStateOf(savedSpan(context)) }
  fun choose(new: CalendarSpan) {
    span = new
    saveSpan(context, new)
  }

  // The date paged to, carried from one span to the other so switching keeps
  // the person's place: null while that's today, so a screen left open
  // overnight comes back to the new one.
  var focusDays by rememberSaveable { mutableStateOf<Int?>(null) }
  val focus = focusDays?.let(CalendarDate::fromCivilDays)
  fun setFocus(date: CalendarDate?) {
    focusDays = date?.civilDays
  }

  // The stretch of time every page lays out, aligned by UTC so a time of day
  // holds still as the days page past. Worked out off the main thread when the
  // place or zone changes: a year of sun cycles.
  val pageFrame by
    produceState<DayFrame?>(null, coordinates, zone) {
      value =
        withContext(Dispatchers.Default) {
          val anchor = com.ordinaryshapes.horizoncalendar.DemoMode.now ?: Instant.now()
          val date = Day.dateContaining(anchor, coordinates, zone)
          DayFrame.around(date, coordinates, zone, DayAlignment.UTC)
        }
    }

  val frame = pageFrame
  if (frame == null) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background))
    return
  }
  when (span) {
    CalendarSpan.DAY ->
      DayPager(
        today = today,
        opening = focus ?: today,
        pageFrame = frame,
        coordinates = coordinates,
        zone = zone,
        format = format,
        now = now,
        span = span,
        onSpan = ::choose,
        onSettings = onSettings,
        onShow = { setFocus(if (it == today) null else it) },
        onSelect = onSelect,
      )
    CalendarSpan.WEEK ->
      WeekPager(
        today = today,
        opening = focus ?: today,
        pageFrame = frame,
        coordinates = coordinates,
        zone = zone,
        format = format,
        now = now,
        span = span,
        onSpan = ::choose,
        onSettings = onSettings,
        // Keeps the day paged to while its week is in view, so going from a
        // day to its week and back returns to it; otherwise today, where the
        // week holds it, or the week's first day.
        onShow = { start ->
          val end = start.addingDays(7)
          if (today >= start && today < end) setFocus(null)
          else if (focus == null || focus < start || focus >= end) setFocus(start)
        },
        onOpen = { date ->
          setFocus(if (date == today) null else date)
          choose(CalendarSpan.DAY)
        },
        onSelect = onSelect,
      )
  }
}

/** Now, moved on at the top of every minute, as SwiftUI's `TimelineView(.everyMinute)`. */
@Composable
private fun rememberMinute(): Instant {
  com.ordinaryshapes.horizoncalendar.DemoMode.now?.let { return it }
  val minute by
    produceState(Instant.now()) {
      while (true) {
        val millis = System.currentTimeMillis()
        delay(60_000 - millis % 60_000 + 1)
        value = Instant.now()
      }
    }
  return minute
}

private fun savedSpan(context: Context): CalendarSpan {
  com.ordinaryshapes.horizoncalendar.DemoMode.spanName?.let { demo ->
    CalendarSpan.entries.firstOrNull { it.name == demo }?.let { return it }
  }
  return context
    .getSharedPreferences("timeline", Context.MODE_PRIVATE)
    .getString("calendarSpan", null)
    ?.let { name -> CalendarSpan.entries.firstOrNull { it.name == name } } ?: CalendarSpan.DAY
}

private fun saveSpan(context: Context, span: CalendarSpan) {
  context.getSharedPreferences("timeline", Context.MODE_PRIVATE).edit { putString("calendarSpan", span.name) }
}
