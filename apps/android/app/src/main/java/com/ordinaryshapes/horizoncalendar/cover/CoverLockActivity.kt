package com.ordinaryshapes.horizoncalendar.cover

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.Display
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * Full-bleed Horizon Time lock screen and cover-screen activity.
 *
 * Shown automatically over the keyguard on Display 0 when the phone locks or
 * wakes, and can also be launched directly onto a secondary cover display
 * (`ActivityOptions.setLaunchDisplayId` or `adb shell am start --display 1`).
 *
 * Optional intent extras for testing/previewing specific moments:
 * - `lat` (Float/Double) & `lon` (Float/Double): override coordinates
 * - `time` (String): ISO-8601 instant (e.g. `2026-12-02T12:00:00Z`) or local `HH:mm`
 */
class CoverLockActivity : Activity() {
  private lateinit var coverView: CoverScreenView

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setShowWhenLocked(true)
    setTurnScreenOn(true)

    window.addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS)

    coverView =
      CoverScreenView(this).apply {
        isFocusable = true
        isFocusableInTouchMode = true
        setOnClickListener {
          if (isPrimaryDisplay()) unlockAndDismiss()
        }
      }
    setContentView(coverView)
    applyImmersiveChrome()
    applyIntentExtras(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    applyIntentExtras(intent)
    coverView.refresh()
  }

  override fun onResume() {
    super.onResume()
    applyImmersiveChrome()
    coverView.refresh()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) applyImmersiveChrome()
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (isPrimaryDisplay()) {
      when (keyCode) {
        KeyEvent.KEYCODE_DPAD_CENTER,
        KeyEvent.KEYCODE_ENTER,
        KeyEvent.KEYCODE_MENU,
        KeyEvent.KEYCODE_BACK -> {
          unlockAndDismiss()
          return true
        }
      }
    }
    return super.onKeyDown(keyCode, event)
  }

  private fun isPrimaryDisplay(): Boolean {
    val id =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        display?.displayId ?: Display.DEFAULT_DISPLAY
      } else {
        @Suppress("DEPRECATION")
        windowManager.defaultDisplay?.displayId ?: Display.DEFAULT_DISPLAY
      }
    return id == Display.DEFAULT_DISPLAY
  }

  private fun unlockAndDismiss() {
    val keyguard = getSystemService(KeyguardManager::class.java)
    if (keyguard != null && keyguard.isKeyguardLocked) {
      keyguard.requestDismissKeyguard(
        this,
        object : KeyguardManager.KeyguardDismissCallback() {
          override fun onDismissSucceeded() {
            finish()
          }

          override fun onDismissError() {
            finish()
          }
        },
      )
    } else {
      finish()
    }
  }

  private fun applyImmersiveChrome() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      @Suppress("DEPRECATION")
      window.setDecorFitsSystemWindows(false)
      window.insetsController?.let { controller ->
        controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
        controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility =
        View.SYSTEM_UI_FLAG_FULLSCREEN or
          View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
          View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
          View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
          View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
          View.SYSTEM_UI_FLAG_LAYOUT_STABLE
    }
  }

  private fun applyIntentExtras(intent: Intent?) {
    if (intent == null) return
    val place = parsePlace(intent)
    if (place != null && intent.getBooleanExtra(EXTRA_SAVE_PLACE, false)) {
      PlaceStore(this).save(place)
    }
    val moment = parseMoment(intent.getStringExtra(EXTRA_TIME))
    if (moment != null || place != null) {
      coverView.setOverride(moment, place)
    } else {
      coverView.setOverride(null, null)
    }
  }

  private fun parsePlace(intent: Intent): HorizonCoordinates? {
    if (!intent.hasExtra(EXTRA_LAT) || !intent.hasExtra(EXTRA_LON)) return null
    val lat = readDoubleExtra(intent, EXTRA_LAT) ?: return null
    val lon = readDoubleExtra(intent, EXTRA_LON) ?: return null
    return HorizonCoordinates(lat, lon)
  }

  private fun readDoubleExtra(intent: Intent, key: String): Double? {
    val asDouble = intent.getDoubleExtra(key, Double.NaN)
    if (!asDouble.isNaN()) return asDouble
    val asFloat = intent.getFloatExtra(key, Float.NaN)
    if (!asFloat.isNaN()) return asFloat.toDouble()
    return intent.getStringExtra(key)?.toDoubleOrNull()
  }

  private fun parseMoment(raw: String?): Instant? {
    if (raw.isNullOrBlank()) return null
    runCatching { return Instant.parse(raw) }
    val parts = raw.split(":").mapNotNull { it.toIntOrNull() }
    if (parts.size >= 2) {
      val zone = ZoneId.systemDefault()
      return LocalDate.now(zone)
        .atTime(LocalTime.of(parts[0].coerceIn(0, 23), parts[1].coerceIn(0, 59)))
        .atZone(zone)
        .toInstant()
    }
    return null
  }

  companion object {
    const val EXTRA_LAT = "lat"
    const val EXTRA_LON = "lon"
    const val EXTRA_TIME = "time"
    const val EXTRA_SAVE_PLACE = "savePlace"
  }
}
