package com.ordinaryshapes.horizonclock

import android.content.Context
import androidx.core.content.edit

/**
 * Which face the clock wears. Made for reflective, monochrome panels such as
 * the Daylight DC-1's, which light themselves from the room by day, so ink
 * on paper reads best, and from a backlight at night, when dark pixels hold
 * most of it back.
 */
enum class ClockFace(val key: String, val title: String, val detail: String) {
  AUTOMATIC("automatic", "Automatic", "Paper while the sky is light, night once it's dark, as the site's sky turns."),
  PAPER("paper", "Paper", "Black on white, always. Best in a lit room."),
  NIGHT("night", "Night", "Grey on black, always. Holds back the backlight in a dark room."),
  ;

  companion object {
    fun of(key: String?): ClockFace = entries.firstOrNull { it.key == key } ?: AUTOMATIC
  }
}

/** The app's one preferences file, which [PlaceStore] keeps the place in too. */
internal const val PREFERENCES = "clock"

/** The clock's face. */
object ClockPreferences {
  private const val KEY_FACE = "face"

  fun face(context: Context): ClockFace =
    ClockFace.of(context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(KEY_FACE, null))

  fun setFace(context: Context, face: ClockFace) {
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit { putString(KEY_FACE, face.key) }
  }
}
