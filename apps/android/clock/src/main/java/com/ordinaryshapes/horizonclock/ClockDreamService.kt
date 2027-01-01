package com.ordinaryshapes.horizonclock

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.service.dreams.DreamService

/**
 * The clock as Android's screen saver, which Android starts when the device
 * is idle on its charger or dock and stops when it's picked up: the way to
 * keep Horizon Time on in a room without keeping the tablet awake off the
 * charger. Chosen in the system's Settings, under Display, Screen saver.
 *
 * Not interactive, so a touch ends it, and bright, so the screen stays as
 * the person set it rather than dimming.
 */
class ClockDreamService : DreamService() {
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    isInteractive = false
    isFullscreen = true
    isScreenBright = true
    val clock = ClockView(this)
    setContentView(clock)
    // A fix where the system gives one to a screen saver; the saved place
    // where it doesn't.
    Locator.locate(this) { clock.refresh() }
  }

  companion object {
    /**
     * The system's screen saver settings, where the clock is chosen, or its
     * display settings where a device has no page of its own for them.
     * Whether it opened either. Tried rather than looked up: since Android 11
     * an app can't see the Settings app to ask whether it answers.
     */
    fun openSettings(context: Context): Boolean {
      for (action in listOf(Settings.ACTION_DREAM_SETTINGS, Settings.ACTION_DISPLAY_SETTINGS)) {
        try {
          context.startActivity(Intent(action))
          return true
        } catch (_: ActivityNotFoundException) {
          continue
        }
      }
      return false
    }
  }
}
