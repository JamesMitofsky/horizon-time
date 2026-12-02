package com.ordinaryshapes.horizoncalendar

import android.content.Intent
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.TimeSpan
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.TimeZone

/**
 * A made-up week for Google Play Store screenshots
 * (`marketing/play-store/capture.sh`), compiled ONLY into debug builds and
 * active only when launched with `--ez demoMode true`. Release builds use the
 * no-op stub in `src/release/`, so zero demo code ships to Play Store.
 *
 * Mirrors `apps/ios/HorizonCalendar/DemoMode.swift`: Tuesday 12 May 2026 in
 * San Francisco, with synthetic calendars and events held purely in memory.
 */
object DemoMode {
  var isOn: Boolean = false
    private set

  val coordinates = HorizonCoordinates(latitude = 37.7749, longitude = -122.4194)
  val zone: ZoneId = ZoneId.of("America/Los_Angeles")

  var now: Instant? = null
    private set

  var spanName: String? = null
    private set

  var hourHeight: Float? = null
    private set

  fun configure(intent: Intent?) {
    if (intent == null || !intent.getBooleanExtra("demoMode", false)) {
      isOn = false
      now = null
      spanName = null
      hourHeight = null
      return
    }
    isOn = true
    TimeZone.setDefault(TimeZone.getTimeZone(zone))
    val timeText = intent.getStringExtra("demoTime") ?: "09:41"
    val parts = timeText.split(":").mapNotNull { it.toIntOrNull() }
    val hour = parts.getOrNull(0) ?: 9
    val minute = parts.getOrNull(1) ?: 41
    now = date(dayOffset = 0, hour = hour, minute = minute)
    spanName = intent.getStringExtra("calendarSpan")?.uppercase()
    val height = intent.getFloatExtra("timelineHourHeight", -1f)
    hourHeight = if (height > 0f) height else null
  }

  val calendars: List<CalendarInfo> =
    listOf(
      CalendarInfo(1L, "Home", "Demo", "demo", 0xFFFF9500.toInt()),
      CalendarInfo(2L, "Work", "Demo", "demo", 0xFF007AFF.toInt()),
      CalendarInfo(3L, "Family", "Demo", "demo", 0xFF34C759.toInt()),
      CalendarInfo(4L, "Fitness", "Demo", "demo", 0xFFAF52DE.toInt()),
    )

  private val calendarsById = calendars.associateBy { it.id }

  private data class Sample(val hour: Int, val minute: Int, val minutes: Int, val title: String, val calId: Long)

  // Tuesday 12 May 2026 onward, repeating weekly — identical to iOS DemoMode.swift.
  private val plans: List<List<Sample>> =
    listOf(
      // Tuesday
      listOf(
        Sample(6, 0, 45, "Sunrise run", 4L),
        Sample(8, 0, 30, "Breakfast with Ada", 3L),
        Sample(9, 30, 60, "Design review", 2L),
        Sample(12, 30, 60, "Lunch with Sam", 1L),
        Sample(14, 0, 60, "Team planning", 2L),
        Sample(16, 30, 45, "School pickup", 3L),
        Sample(19, 15, 60, "Golden hour walk", 1L),
        Sample(20, 45, 75, "Dinner with friends", 3L),
      ),
      // Wednesday
      listOf(
        Sample(6, 15, 60, "Yoga", 4L),
        Sample(9, 0, 30, "Standup", 2L),
        Sample(11, 0, 60, "Interview", 2L),
        Sample(15, 30, 45, "Dentist", 1L),
        Sample(18, 30, 90, "Book club", 1L),
      ),
      // Thursday
      listOf(
        Sample(7, 0, 45, "Swim", 4L),
        Sample(10, 0, 30, "1:1 with Priya", 2L),
        Sample(13, 30, 120, "Workshop", 2L),
        Sample(19, 30, 90, "Dinner at Nopa", 3L),
      ),
      // Friday
      listOf(
        Sample(6, 0, 45, "Sunrise run", 4L),
        Sample(9, 30, 60, "Design review", 2L),
        Sample(12, 0, 60, "Team lunch", 2L),
        Sample(17, 0, 60, "Drinks with Lee", 1L),
        Sample(20, 0, 120, "Movie night", 3L),
      ),
      // Saturday
      listOf(
        Sample(7, 30, 90, "Farmers market", 1L),
        Sample(10, 0, 150, "Hike at Lands End", 4L),
        Sample(15, 0, 90, "Soccer game", 3L),
        Sample(19, 45, 75, "Sunset picnic", 3L),
      ),
      // Sunday
      listOf(
        Sample(9, 0, 90, "Brunch with Mia", 3L),
        Sample(13, 0, 120, "Gardening", 1L),
        Sample(18, 0, 30, "Call Mom", 3L),
      ),
      // Monday
      listOf(
        Sample(6, 30, 60, "Gym", 4L),
        Sample(9, 0, 30, "Standup", 2L),
        Sample(10, 0, 90, "Roadmap planning", 2L),
        Sample(13, 0, 60, "Lunch with Sam", 1L),
        Sample(16, 0, 45, "Customer call", 2L),
        Sample(18, 30, 60, "Cook together", 3L),
      ),
    )

  private val allEvents: List<CalendarEvent> by lazy {
    var nextId = 1L
    (-21..21).flatMap { day ->
      val index = ((day % 7) + 7) % 7
      plans[index].map { sample ->
        val cal = calendarsById.getValue(sample.calId)
        val start = date(day, sample.hour, sample.minute)
        val end = start.plusSeconds(sample.minutes * 60L)
        val id = nextId++
        CalendarEvent(
          instanceId = id,
          eventId = id,
          title = sample.title,
          start = start,
          end = end,
          color = cal.color,
          location = "",
          calendarTitle = cal.title,
        )
      }
    }
  }

  fun events(span: TimeSpan, calendarIds: List<Long>): List<CalendarEvent> {
    val allowedTitles = calendarIds.mapNotNull { calendarsById[it]?.title }.toSet()
    return allEvents.filter {
      it.calendarTitle in allowedTitles && it.start.isBefore(span.end) && it.end.isAfter(span.start)
    }
  }

  private fun date(dayOffset: Int, hour: Int, minute: Int): Instant =
    LocalDate.of(2026, 5, 12).plusDays(dayOffset.toLong()).atTime(LocalTime.of(hour, minute)).atZone(zone).toInstant()
}
