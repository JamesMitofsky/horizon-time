package com.ordinaryshapes.horizoncalendar.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizoncalendar.cover.CoverPreferences
import com.ordinaryshapes.horizoncalendar.cover.CoverScreenService
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonTime
import com.ordinaryshapes.horizontimekit.LiveReading
import java.time.Duration
import java.time.Instant
import java.util.concurrent.Executors

/**
 * When the widgets are redrawn, and the alarm that redraws them.
 *
 * The time itself needs none of this: the launcher runs it (`LiveCount`). What
 * it can't do is move the sun, or start counting from the next crossing, so an
 * alarm redraws the widgets for those: every few minutes for the sky, and at
 * the instants `LiveReading.changesAt` names. A late one leaves an old sky and
 * a count from the last crossing that is still true, not a stopped clock.
 *
 * The alarm doesn't wake the device: one that falls due while the screen is off
 * goes off as it comes back on, which is when anyone can see a widget. Each is
 * set before the widgets are drawn, so a drawing that fails can't be the last,
 * and the widget's own periodic update sets it again if it's ever cleared.
 */
object WidgetTicks {
  private const val TAG = "WidgetTicks"

  /**
   * How often the sky is redrawn. Six an hour stays inside what Android allows
   * an app it considers only occasionally used.
   */
  private val SKY_STEP: Duration = Duration.ofMinutes(10)

  /** How often the cover screen's sky is redrawn where the reading holds still. */
  private val STILL_STEP: Duration = Duration.ofMinutes(5)

  /** Android sets an alarm this near exactly, whichever kind is asked for. */
  private val NEAR: Duration = Duration.ofSeconds(10)

  /** One at a time, in order, so an older drawing never lands on a newer one. */
  private val drawing = Executors.newSingleThreadExecutor()

  /** When either reading's text next changes after `now`, for the cover screen, which draws each minute itself. */
  fun nextChange(place: HorizonCoordinates?, now: Instant): Instant? {
    place ?: return null
    return listOfNotNull(HorizonTime.at(now, place)?.changesAt, HorizonTime.flipside(now, place)?.changesAt).minOrNull()
      ?: now.plus(STILL_STEP)
  }

  /**
   * How long before it must a count changes format, which covers an alarm that
   * late: a minute where alarms are exact, and a quarter of an hour where
   * Android picks the moment.
   */
  fun margin(context: Context): Duration =
    if (isExact(context.getSystemService(AlarmManager::class.java))) Duration.ofMinutes(1) else Duration.ofMinutes(15)

  /** Sets the next alarm and redraws every widget, off the main thread, then calls `done`. */
  fun refreshSoon(context: Context, done: () -> Unit = {}) {
    val app = context.applicationContext
    drawing.execute {
      try {
        schedule(app)
        val manager = AppWidgetManager.getInstance(app)
        if (manager != null) HorizonTimeWidget.draw(app, manager, widgets(app, manager), Instant.now())
      } catch (e: RuntimeException) {
        Log.w(TAG, "Couldn't redraw the widgets", e)
      } finally {
        done()
      }
    }
  }

  /** Sets the alarm for the widgets' next redraw, or clears it where there are no widgets or no place. */
  fun schedule(context: Context) {
    val now = Instant.now()
    val manager = AppWidgetManager.getInstance(context)
    val place = PlaceStore(context).saved()
    if (manager == null || place == null || widgets(context, manager).isEmpty()) {
      context.getSystemService(AlarmManager::class.java)?.cancel(alarm(context, null))
      return
    }
    val changesAt = LiveReading.at(now, place, margin(context))?.changesAt
    setAlarm(context, listOfNotNull(changesAt, now + SKY_STEP).min(), now)
  }

  /**
   * Sets the alarm for a redraw `due` then. Where the person hasn't allowed
   * exact alarms, Android may deliver one late by up to three quarters of the
   * wait, so it's set for four sevenths of the way, which at its latest is
   * `due`; `isEarly` sets it again for what's left.
   */
  private fun setAlarm(context: Context, due: Instant, now: Instant) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val intent = alarm(context, due)
    val wait = Duration.between(now, due)
    val early = if (wait > NEAR) now + wait.multipliedBy(4).dividedBy(7) else due
    if (isExact(alarms)) {
      try {
        alarms.setExact(AlarmManager.RTC, due.toEpochMilli(), intent)
        return
      } catch (_: SecurityException) {
        // Revoked between the check and the call.
      }
    }
    alarms.set(AlarmManager.RTC, early.toEpochMilli(), intent)
  }

  /** Whether an alarm went off on the way to its redraw, in which case it's set again for the rest. */
  fun isEarly(context: Context, intent: Intent): Boolean {
    if (intent.action != ACTION_TICK) return false
    val due = Instant.ofEpochMilli(intent.getLongExtra(EXTRA_DUE, 0))
    val now = Instant.now()
    if (now >= due || Duration.between(now, due) > SKY_STEP) return false
    setAlarm(context, due, now)
    return true
  }

  private fun alarm(context: Context, due: Instant?): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, WidgetTickReceiver::class.java).setAction(ACTION_TICK).putExtra(EXTRA_DUE, due?.toEpochMilli() ?: 0),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  private fun isExact(alarms: AlarmManager?): Boolean =
    alarms != null && (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms())

  private fun widgets(context: Context, manager: AppWidgetManager): IntArray =
    manager.getAppWidgetIds(ComponentName(context, HorizonTimeWidgetReceiver::class.java)) ?: IntArray(0)

  const val ACTION_TICK = "com.ordinaryshapes.horizoncalendar.action.WIDGET_TICK"
  private const val EXTRA_DUE = "due"
}

/**
 * The alarm going off, and whatever moves the clock under the widgets: a
 * restart, which clears alarms and the clock the counts run on, a change of
 * time or zone, an update of the app, and the exact-alarm permission being
 * granted.
 */
class WidgetTickReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    if (WidgetTicks.isEarly(app, intent)) return
    val pending = goAsync()
    WidgetTicks.refreshSoon(app) { pending.finish() }
    // After the widgets, which a cover screen that can't start mustn't stop.
    if (!CoverPreferences.isEnabled(app)) return
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
      runCatching { CoverScreenService.start(app) }
    } else {
      CoverScreenService.refreshIfRunning(app)
    }
  }
}
