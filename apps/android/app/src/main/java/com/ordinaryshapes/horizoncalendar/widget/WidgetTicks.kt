package com.ordinaryshapes.horizoncalendar.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.state.updateAppWidgetState
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizoncalendar.cover.CoverPreferences
import com.ordinaryshapes.horizoncalendar.cover.CoverScreenService
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonTime
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * When the widgets change, and the alarm that changes them.
 *
 * The iOS widget hands WidgetKit a timeline with an entry at every instant
 * either reading changes, which is its own minute tick counted from or to its
 * crossing, not the clock's. Android widgets have no timeline, so the app sets
 * an alarm for the next of those instants, redraws the widgets when it goes
 * off, and sets the next. The alarm doesn't wake the device: one that falls due
 * while the screen is off goes off as it comes back on, which is when anyone
 * can see a widget.
 *
 * Exactly on time where the person has let the app set exact alarms (Settings
 * offers it); otherwise Android may deliver it up to most of a minute late.
 */
object WidgetTicks {
  /**
   * Bumped in each widget's state before it's redrawn. A Glance widget whose
   * session is still running recomposes only when its state changes, and the
   * widgets read the clock as they compose, so this is what makes them read it
   * again.
   */
  val TICK = longPreferencesKey("tick")

  /** How often the sky is redrawn where the reading holds still, because the sun doesn't cross the horizon there. */
  private val SKY_STEP: Duration = Duration.ofMinutes(5)

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

  /** When either reading's text next changes after `now`, or the sky's next step where there's no reading. */
  fun nextChange(place: HorizonCoordinates?, now: Instant): Instant? {
    place ?: return null
    return listOfNotNull(HorizonTime.at(now, place)?.changesAt, HorizonTime.flipside(now, place)?.changesAt).minOrNull()
      ?: now.plus(SKY_STEP)
  }

  /** Redraws every widget and sets the alarm for the next change. */
  suspend fun refresh(context: Context) {
    val manager = GlanceAppWidgetManager(context)
    val stamp = System.currentTimeMillis()
    val widget = HorizonTimeWidget()
    for (id in manager.getGlanceIds(widget.javaClass)) {
      updateAppWidgetState(context, id) { it[TICK] = stamp }
      widget.update(context, id)
    }
    schedule(context)
  }

  /** `refresh`, from outside a coroutine: when the place moves, or an alarm goes off. */
  fun refreshSoon(context: Context) {
    val app = context.applicationContext
    scope.launch { refresh(app) }
  }

  /** Sets the alarm for the widgets' next change, or clears it where there are no widgets or no place. */
  fun schedule(context: Context) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val intent =
      PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, WidgetTickReceiver::class.java).setAction(ACTION_TICK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    val next = if (hasWidgets(context)) nextChange(PlaceStore(context).saved(), Instant.now()) else null
    if (next == null) {
      alarms.cancel(intent)
      return
    }
    val at = next.toEpochMilli()
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    try {
      if (exact) alarms.setExact(AlarmManager.RTC, at, intent) else alarms.set(AlarmManager.RTC, at, intent)
    } catch (_: SecurityException) {
      // Revoked between the check and the call.
      alarms.set(AlarmManager.RTC, at, intent)
    }
  }

  private fun hasWidgets(context: Context): Boolean {
    val manager = AppWidgetManager.getInstance(context) ?: return false
    return manager.getAppWidgetIds(ComponentName(context, HorizonTimeWidgetReceiver::class.java)).isNotEmpty()
  }

  const val ACTION_TICK = "com.ordinaryshapes.horizoncalendar.action.WIDGET_TICK"
}

/**
 * The alarm going off, and whatever moves the clock under the widgets: a
 * restart, which clears alarms, a change of time or zone, an update of the
 * app, and the exact-alarm permission being granted.
 */
class WidgetTickReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    val app = context.applicationContext
    if (intent.action == Intent.ACTION_BOOT_COMPLETED && CoverPreferences.isEnabled(app)) {
      CoverScreenService.start(app)
    } else if (CoverPreferences.isEnabled(app)) {
      CoverScreenService.refreshIfRunning(app)
    }
    CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
      try {
        WidgetTicks.refresh(app)
      } finally {
        pending.finish()
      }
    }
  }
}
