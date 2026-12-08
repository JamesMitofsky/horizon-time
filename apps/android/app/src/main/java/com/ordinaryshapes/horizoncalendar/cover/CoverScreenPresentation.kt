package com.ordinaryshapes.horizoncalendar.cover

import android.app.Presentation
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Display
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import java.time.Instant

/**
 * Projects `CoverScreenView` directly onto a secondary physical display
 * (e.g., the TCL Flip 2's 1.44" exterior cover screen, Display 1).
 *
 * When `SYSTEM_ALERT_WINDOW` is granted, the presentation uses
 * `TYPE_APPLICATION_OVERLAY` so it remains visible above the system lock
 * screen while the phone is closed.
 */
class CoverScreenPresentation(
  outerContext: Context,
  display: Display,
) : Presentation(outerContext, display) {
  private var coverView: CoverScreenView? = null
  private var pendingMoment: Instant? = null
  private var pendingPlace: HorizonCoordinates? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window?.apply {
      if (Settings.canDrawOverlays(context)) {
        setType(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY)
      }
      @Suppress("DEPRECATION")
      addFlags(
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
          WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
          WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
          WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
      )
    }

    val view =
      CoverScreenView(context).apply {
        layoutParams =
          ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
          )
        if (pendingMoment != null || pendingPlace != null) {
          setOverride(pendingMoment, pendingPlace)
        }
      }
    coverView = view
    setContentView(view)
    hideSystemBars()
  }

  private fun hideSystemBars() {
    val w = window ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      @Suppress("DEPRECATION")
      w.setDecorFitsSystemWindows(false)
      w.insetsController?.let { controller ->
        controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
        controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    } else {
      @Suppress("DEPRECATION")
      w.decorView.systemUiVisibility =
        View.SYSTEM_UI_FLAG_FULLSCREEN or
          View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
          View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
          View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
          View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
  }

  fun refresh() {
    coverView?.refresh()
  }

  fun setOverride(moment: Instant?, place: HorizonCoordinates?) {
    pendingMoment = moment
    pendingPlace = place
    coverView?.setOverride(moment, place)
  }
}
