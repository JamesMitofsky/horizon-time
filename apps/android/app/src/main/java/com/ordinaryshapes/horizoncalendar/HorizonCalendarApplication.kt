package com.ordinaryshapes.horizoncalendar

import android.app.Application
import android.content.Context

/**
 * Holds what lives as long as the app: the calendars, the place, and the
 * timelines built from them, which the screen and the widgets share.
 */
class HorizonCalendarApplication : Application() {
  val places by lazy { PlaceStore(this) }
  val calendars by lazy { CalendarStore(this) }
  val location by lazy { LocationModel(this, places) }
  val timelines by lazy { TimelineModels(calendars) }
}

val Context.horizonApp: HorizonCalendarApplication
  get() = applicationContext as HorizonCalendarApplication
