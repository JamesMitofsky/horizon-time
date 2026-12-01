package com.ordinaryshapes.horizoncalendar

import android.content.Context
import androidx.core.content.edit
import com.ordinaryshapes.horizontimekit.HorizonCoordinates

/**
 * The last place the sun was read for, kept so the calendar opens straight
 * away and the widgets have a sky to draw before the app runs again.
 *
 * The iOS app keeps it in an App Group because its widget is another process.
 * On Android the widgets run in the app's own process, so the app's own
 * preferences are shared with them already.
 */
class PlaceStore(context: Context) {
  private val preferences = context.getSharedPreferences("horizon_shared", Context.MODE_PRIVATE)

  /** The place saved, or null if none is. A place at 0°, 0° is still a place. */
  fun saved(): HorizonCoordinates? {
    if (!preferences.contains(LATITUDE) || !preferences.contains(LONGITUDE)) return null
    return HorizonCoordinates(
      Double.fromBits(preferences.getLong(LATITUDE, 0)),
      Double.fromBits(preferences.getLong(LONGITUDE, 0)),
    )
  }

  /** Kept bit for bit: preferences have no double, and a float would move it by metres. */
  fun save(place: HorizonCoordinates) {
    preferences.edit {
      putLong(LATITUDE, place.latitude.toRawBits())
      putLong(LONGITUDE, place.longitude.toRawBits())
    }
  }

  private companion object {
    const val LATITUDE = "lastLatitude"
    const val LONGITUDE = "lastLongitude"
  }
}
