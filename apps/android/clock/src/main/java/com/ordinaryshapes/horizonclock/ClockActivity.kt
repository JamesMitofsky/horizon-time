package com.ordinaryshapes.horizonclock

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import java.time.Instant

/**
 * The clock, full screen and kept on for as long as it's in front: for a
 * tablet on a stand, where the screen saver ([ClockDreamService]) can't be
 * chosen or the tablet isn't charging. Back leaves it.
 *
 * Extras for previewing a moment, as the calendar's cover screen takes them:
 * `lat` and `lon` for a place, `time` for an ISO-8601 instant, and `face`
 * for `automatic`, `paper` or `night`.
 */
class ClockActivity : Activity() {
  private lateinit var clock: ClockView

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    clock = ClockView(this).apply { keepScreenOn = true }
    setContentView(clock)
    applyExtras(intent)
  }

  /** A fresh fix each time it comes to the front, drawn as soon as it lands. */
  override fun onStart() {
    super.onStart()
    Locator.locate(this) { clock.refresh() }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    applyExtras(intent)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) hideSystemBars()
  }

  /** Bars hidden until a swipe from the edge brings them back for a moment. */
  private fun hideSystemBars() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.setDecorFitsSystemWindows(false)
      window.insetsController?.let {
        it.hide(WindowInsets.Type.systemBars())
        it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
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

  private fun applyExtras(intent: Intent?) {
    intent ?: return
    val lat = intent.getStringExtra(EXTRA_LAT)?.toDoubleOrNull()
    val lon = intent.getStringExtra(EXTRA_LON)?.toDoubleOrNull()
    val place = if (lat != null && lon != null) HorizonCoordinates(lat, lon) else null
    val moment = intent.getStringExtra(EXTRA_TIME)?.let { runCatching { Instant.parse(it) }.getOrNull() }
    val face = intent.getStringExtra(EXTRA_FACE)?.let { key -> ClockFace.entries.firstOrNull { it.key == key } }
    clock.setOverride(moment, place, face)
  }

  companion object {
    const val EXTRA_LAT = "lat"
    const val EXTRA_LON = "lon"
    const val EXTRA_TIME = "time"
    const val EXTRA_FACE = "face"

    fun open(context: Context) {
      context.startActivity(Intent(context, ClockActivity::class.java))
    }
  }
}
