package com.ordinaryshapes.horizoncalendar.cover

import android.app.ActivityOptions
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Display
import androidx.core.content.ContextCompat
import com.ordinaryshapes.horizoncalendar.MainActivity
import com.ordinaryshapes.horizoncalendar.R
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * Keeps Horizon Time running exclusively on the exterior cover display
 * (Display 1 on dual-screen flip phones like the TCL Flip 2).
 *
 * The primary inner screen (Display 0) is never overlaid or replaced.
 */
class CoverScreenService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var displayManager: DisplayManager? = null
  private var presentation: CoverScreenPresentation? = null
  private var activeOuterDisplayId: Int = Display.INVALID_DISPLAY

  private var overrideMoment: Instant? = null
  private var overridePlace: HorizonCoordinates? = null

  private val displayListener =
    object : DisplayManager.DisplayListener {
      override fun onDisplayAdded(displayId: Int) {
        if (displayId != Display.DEFAULT_DISPLAY) attachOuterDisplay()
      }

      override fun onDisplayRemoved(displayId: Int) {
        if (displayId == activeOuterDisplayId) detachOuterDisplay()
      }

      override fun onDisplayChanged(displayId: Int) {
        if (displayId != Display.DEFAULT_DISPLAY) {
          val current = presentation
          if (current == null || !current.isShowing) attachOuterDisplay() else current.refresh()
        }
      }
    }

  private val systemReceiver =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
          Intent.ACTION_SCREEN_OFF,
          Intent.ACTION_SCREEN_ON,
          Intent.ACTION_TIME_TICK,
          Intent.ACTION_TIME_CHANGED,
          Intent.ACTION_TIMEZONE_CHANGED -> {
            refreshOrAttachOuterDisplay()
          }
        }
      }
    }

  override fun onCreate() {
    super.onCreate()
    startForegroundCompat()

    displayManager = getSystemService(DisplayManager::class.java)
    displayManager?.registerDisplayListener(displayListener, handler)

    val filter =
      IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_TIME_TICK)
        addAction(Intent.ACTION_TIME_CHANGED)
        addAction(Intent.ACTION_TIMEZONE_CHANGED)
      }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(systemReceiver, filter, RECEIVER_NOT_EXPORTED)
    } else {
      @Suppress("UnspecifiedRegisterReceiverFlag")
      registerReceiver(systemReceiver, filter)
    }

    attachOuterDisplay()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        CoverPreferences.setEnabled(this, false)
        stopSelf()
        return START_NOT_STICKY
      }
      ACTION_SET_PREVIEW -> {
        overridePlace = parsePlace(intent)
        overrideMoment = parseMoment(intent.getStringExtra(CoverLockActivity.EXTRA_TIME))
        presentation?.setOverride(overrideMoment, overridePlace)
        if (presentation == null) attachOuterDisplay()
      }
      ACTION_REFRESH -> {
        refreshOrAttachOuterDisplay()
      }
      else -> {
        CoverPreferences.setEnabled(this, true)
        refreshOrAttachOuterDisplay()
      }
    }
    return START_STICKY
  }

  override fun onDestroy() {
    runCatching { unregisterReceiver(systemReceiver) }
    displayManager?.unregisterDisplayListener(displayListener)
    detachOuterDisplay()
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun refreshOrAttachOuterDisplay() {
    val current = presentation
    if (current != null && current.isShowing) {
      current.refresh()
    } else {
      attachOuterDisplay()
    }
  }

  private fun attachOuterDisplay() {
    val dm = displayManager ?: return
    // Check all displays (not only DISPLAY_CATEGORY_PRESENTATION) because vendor
    // cover screens and emulator secondary displays may omit FLAG_PRESENTATION.
    val outer =
      dm.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION).firstOrNull()
        ?: dm.displays.firstOrNull { it.displayId != Display.DEFAULT_DISPLAY }
        ?: return

    detachOuterDisplay()
    activeOuterDisplayId = outer.displayId

    if (Settings.canDrawOverlays(this)) {
      try {
        val displayContext = createDisplayContext(outer)
        val p = CoverScreenPresentation(displayContext, outer)
        if (overrideMoment != null || overridePlace != null) {
          p.setOverride(overrideMoment, overridePlace)
        }
        p.show()
        presentation = p
        Log.i(TAG, "Showing CoverScreenPresentation exclusively on outer display ${outer.displayId}")
        return
      } catch (e: Exception) {
        Log.w(TAG, "Presentation overlay failed on outer display ${outer.displayId}, falling back to activity", e)
      }
    }

    // Fallback when SYSTEM_ALERT_WINDOW is not granted: launch CoverLockActivity on the outer display only.
    launchCoverActivityOn(outer.displayId)
  }

  private fun detachOuterDisplay() {
    presentation?.let { p -> runCatching { p.dismiss() } }
    presentation = null
    activeOuterDisplayId = Display.INVALID_DISPLAY
  }

  private fun launchCoverActivityOn(displayId: Int) {
    if (displayId == Display.DEFAULT_DISPLAY) return
    val intent =
      Intent(this, CoverLockActivity::class.java).apply {
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_NO_ANIMATION
        )
        overridePlace?.let {
          putExtra(CoverLockActivity.EXTRA_LAT, it.latitude)
          putExtra(CoverLockActivity.EXTRA_LON, it.longitude)
        }
        overrideMoment?.let { putExtra(CoverLockActivity.EXTRA_TIME, it.toString()) }
      }
    val options = ActivityOptions.makeBasic().apply { launchDisplayId = displayId }
    runCatching { startActivity(intent, options.toBundle()) }
      .onFailure { Log.w(TAG, "Failed to launch CoverLockActivity on display $displayId", it) }
  }

  private fun startForegroundCompat() {
    val manager = getSystemService(NotificationManager::class.java)
    if (manager != null && manager.getNotificationChannel(CHANNEL_ID) == null) {
      val channel =
        NotificationChannel(
          CHANNEL_ID,
          "Outer Cover Screen",
          NotificationManager.IMPORTANCE_MIN,
        ).apply {
          description = "Keeps Horizon Time on the exterior cover display."
          setShowBadge(false)
        }
      manager.createNotificationChannel(channel)
    }

    val openIntent =
      PendingIntent.getActivity(
        this,
        0,
        Intent(this, MainActivity::class.java),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    val notification =
      Notification.Builder(this, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_launcher_foreground)
        .setContentTitle("Horizon Time outer screen")
        .setContentText("Showing the current sky on the exterior cover display")
        .setContentIntent(openIntent)
        .setOngoing(true)
        .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun parsePlace(intent: Intent): HorizonCoordinates? {
    if (!intent.hasExtra(CoverLockActivity.EXTRA_LAT) || !intent.hasExtra(CoverLockActivity.EXTRA_LON)) {
      return null
    }
    val lat = readDoubleExtra(intent, CoverLockActivity.EXTRA_LAT) ?: return null
    val lon = readDoubleExtra(intent, CoverLockActivity.EXTRA_LON) ?: return null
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
    private const val TAG = "CoverScreenService"
    private const val CHANNEL_ID = "horizon_cover_screen"
    private const val NOTIFICATION_ID = 1101

    const val ACTION_START = "com.ordinaryshapes.horizoncalendar.action.COVER_START"
    const val ACTION_STOP = "com.ordinaryshapes.horizoncalendar.action.COVER_STOP"
    const val ACTION_REFRESH = "com.ordinaryshapes.horizoncalendar.action.COVER_REFRESH"
    const val ACTION_SET_PREVIEW = "com.ordinaryshapes.horizoncalendar.action.COVER_PREVIEW"

    fun start(context: Context) {
      CoverPreferences.setEnabled(context, true)
      val intent = Intent(context, CoverScreenService::class.java).setAction(ACTION_START)
      ContextCompat.startForegroundService(context, intent)
    }

    fun stop(context: Context) {
      CoverPreferences.setEnabled(context, false)
      context.stopService(Intent(context, CoverScreenService::class.java))
    }

    fun refreshIfRunning(context: Context) {
      if (!CoverPreferences.isEnabled(context)) return
      val intent = Intent(context, CoverScreenService::class.java).setAction(ACTION_REFRESH)
      runCatching { ContextCompat.startForegroundService(context, intent) }
    }
  }
}
