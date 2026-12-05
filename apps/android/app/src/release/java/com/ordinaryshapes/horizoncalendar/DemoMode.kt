package com.ordinaryshapes.horizoncalendar

import android.content.Intent
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.TimeSpan
import java.time.Instant
import java.time.ZoneId

/** Release stub: demo mode never exists in release builds. */
object DemoMode {
  const val isOn: Boolean = false
  val coordinates: HorizonCoordinates = HorizonCoordinates(0.0, 0.0)
  val zone: ZoneId get() = ZoneId.systemDefault()
  val now: Instant? = null
  val spanName: String? = null
  val hourHeight: Float? = null
  val calendars: List<CalendarInfo> = emptyList()

  fun configure(intent: Intent?) {}

  fun events(span: TimeSpan, calendarIds: List<Long>): List<CalendarEvent> = emptyList()
}
