package com.ordinaryshapes.horizoncalendar.cover

import android.content.Context
import androidx.core.content.edit

/** Whether Horizon Time should take over the lock screen and any external cover display. */
object CoverPreferences {
  private const val PREFS = "horizon_shared"
  private const val KEY_ENABLED = "cover_lock_screen_enabled"

  fun isEnabled(context: Context): Boolean =
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, false)

  fun setEnabled(context: Context, enabled: Boolean) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit {
      putBoolean(KEY_ENABLED, enabled)
    }
  }
}
