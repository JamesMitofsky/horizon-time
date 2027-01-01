package com.ordinaryshapes.horizoncalendar

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.ordinaryshapes.horizoncalendar.ui.HorizonTheme
import com.ordinaryshapes.horizoncalendar.ui.RootScreen
import com.ordinaryshapes.horizoncalendar.widget.WidgetTicks

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    DemoMode.configure(intent)
    if (DemoMode.isOn) {
      horizonApp.calendars.refreshAccess()
      horizonApp.location.refresh()
    }
    // The bar and the timeline run under the status and navigation bars,
    // and pad themselves clear of them.
    enableEdgeToEdge()
    setContent { HorizonTheme { RootScreen() } }
  }

  /** Back from Settings, or from somewhere else entirely. */
  override fun onResume() {
    super.onResume()
    val app = horizonApp
    app.calendars.refreshAccess()
    app.location.refresh()
    // Redraws the widgets and sets their alarm again, in case anything cleared it.
    WidgetTicks.refreshSoon(this)
  }
}
