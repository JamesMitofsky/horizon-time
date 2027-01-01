package com.ordinaryshapes.horizoncalendar.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.ordinaryshapes.horizoncalendar.MainActivity
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizoncalendar.R
import com.ordinaryshapes.horizoncalendar.abbreviation
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonDirection
import com.ordinaryshapes.horizontimekit.LiveCount
import com.ordinaryshapes.horizontimekit.LiveReading
import com.ordinaryshapes.horizontimekit.Sky
import com.ordinaryshapes.horizontimekit.SkyPoint
import com.ordinaryshapes.horizontimekit.SkyScheme
import java.time.Instant
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Horizon Time now, where the person is, over the site's sky: large, in the
 * bottom corner, with its flipside beneath in smaller type, and nothing else.
 * The crossings' clock times are the app's; here the sky says what the day is
 * doing, and the two readings are all the widget shows.
 *
 * The launcher keeps the time, not the app: each count is a `Chronometer`,
 * which ticks in the launcher's own process whether or not Android lets the app
 * run. The app is left the sky, the labels and which crossings to count from,
 * which `WidgetTicks` has it redraw.
 *
 * It reads the app's saved place. On iOS the widget can take a fix of its own,
 * but Android gives a widget's process no location while the app isn't in the
 * foreground without asking for location all the time, which a calendar
 * doesn't need; the app saves the place each time it runs, and redraws the
 * widgets when it moves.
 *
 * Its class name is what a widget on a Home Screen is bound to: renaming it
 * removes every one.
 */
class HorizonTimeWidgetReceiver : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = redraw(context)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    redraw(context)

  override fun onDisabled(context: Context) = WidgetTicks.schedule(context)

  private fun redraw(context: Context) {
    val pending = goAsync()
    WidgetTicks.refreshSoon(context) { pending.finish() }
  }
}

/** The iOS widget's families, by the size a widget is shown at. */
private enum class Family(
  /**
   * Where the text sits, as fractions of the widget: the reading's lines and
   * the flipside's, over the padding at the bottom, with some room above.
   */
  val textArea: FrameArea,
  /** The reading's size before it's fitted to the width. */
  val readingSize: Float,
) {
  SMALL(FrameArea(0f, 0.3f, 0.9f, 0.7f), 44f),
  MEDIUM(FrameArea(0f, 0.35f, 0.85f, 0.65f), 44f),
  LARGE(FrameArea(0f, 0.6f, 0.85f, 0.4f), 60f);

  companion object {
    fun of(size: SizeF): Family =
      when {
        size.width < 250 -> SMALL
        size.height < 250 -> MEDIUM
        else -> LARGE
      }
  }
}

/**
 * The text's colours over the sky, from the site's preview image: its
 * foreground for the reading, the site's thinned ink for the label beside it,
 * and a grey for a note in the reading's place.
 */
private enum class TextColors(val primary: Int, val label: Int, val secondary: Int) {
  LIGHT(0xFF121212.toInt(), 0x8C121212.toInt(), 0xFF3F3F46.toInt()),
  DARK(0xFFFAFAFA.toInt(), 0x9EFAFAFA.toInt(), 0xFFC9C9CF.toInt());

  companion object {
    fun of(scheme: SkyScheme): TextColors =
      when (scheme) {
        SkyScheme.LIGHT -> LIGHT
        SkyScheme.DARK -> DARK
      }
  }
}

/** Draws the widgets: everything about them but the time passing, which the launcher sees to. */
object HorizonTimeWidget {
  private const val TAG = "HorizonTimeWidget"

  /** The label beside a small widget's figures, against their size. */
  private const val SMALL_LABEL_SCALE = 0.55f

  /** The flipside's size, against the reading's. */
  private const val FLIPSIDE_SCALE = 0.4f

  /** Draws every widget in `ids` as it stands at `now`. One that can't be drawn doesn't stop the rest. */
  fun draw(context: Context, manager: AppWidgetManager, ids: IntArray, now: Instant) {
    val place = PlaceStore(context).saved()
    val live = place?.let { LiveReading.at(now, it, WidgetTicks.margin(context)) }
    for (id in ids) {
      try {
        manager.updateAppWidget(id, views(context, manager.getAppWidgetOptions(id), now, place, live))
      } catch (e: RuntimeException) {
        Log.w(TAG, "Couldn't draw widget $id", e)
      }
    }
  }

  /**
   * The widget at each size the launcher may show it at, since its sky is a
   * picture of that size: from Android 12 the launcher names them, and before
   * it they're the widget upright and on its side.
   */
  private fun views(
    context: Context,
    options: Bundle,
    now: Instant,
    place: HorizonCoordinates?,
    live: LiveReading?,
  ): RemoteViews {
    fun at(size: SizeF) = views(context, size, now, place, live)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      @Suppress("DEPRECATION")
      val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty().distinct()
      // A RemoteViews takes at most 16.
      if (sizes.isNotEmpty()) return RemoteViews(sizes.take(16).associateWith(::at))
    }
    fun dp(key: String, otherwise: Int) = (options.getInt(key).takeIf { it > 0 } ?: otherwise).toFloat()
    val narrow = dp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180)
    val short = dp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)
    val portrait = at(SizeF(narrow, dp(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, short.roundToInt())))
    val landscape = at(SizeF(dp(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, narrow.roundToInt()), short))
    return RemoteViews(landscape, portrait)
  }

  private fun views(
    context: Context,
    size: SizeF,
    now: Instant,
    place: HorizonCoordinates?,
    live: LiveReading?,
  ): RemoteViews {
    val family = Family.of(size)
    // The sky's colour behind the reading, which runs from the leading edge,
    // sets the text's scheme, as the site's preview image reads it.
    val sky = place?.let { Sky.at(now, it, SkyPoint(0.3, family.textArea.centerY.toDouble())) }
    val colors = TextColors.of(sky?.scheme ?: SkyScheme.LIGHT)
    val views = RemoteViews(context.packageName, R.layout.widget_horizon_time)

    views.setImageViewBitmap(R.id.sky, SkyPainter.paint(context, sky, size.width, size.height, family.textArea))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // The launcher's own corner radius.
      views.setViewOutlinePreferredRadiusDimen(
        android.R.id.background,
        android.R.dimen.system_app_widget_background_radius,
      )
      views.setBoolean(android.R.id.background, "setClipToOutline", true)
    }
    views.setOnClickPendingIntent(android.R.id.background, openApp(context))

    val paddingDp = if (size.height < 100f) 10f else 16f
    val padding = (paddingDp * context.resources.displayMetrics.density).roundToInt()
    views.setViewPadding(R.id.content, padding, padding, padding, padding)
    val textWidth = size.width - 2 * paddingDp

    if (live != null) {
      val small = family == Family.SMALL
      // Small widths use the two-letter abbreviation (`PR`, `TS`, …) beside
      // the time so the reading stays on one line.
      val label = live.reading.time.label.let { if (small) it.abbreviation else it.rawValue }
      val labelScale = if (small) SMALL_LABEL_SCALE else 1f
      // Both lines fit the height, shrinking together where it's short.
      val largest = min(family.readingSize, (size.height - 2 * paddingDp) / (lineHeight * (1 + FLIPSIDE_SCALE)))
      val reading = Line(R.id.reading_count, R.id.reading_label, live.reading, label, labelScale)
      reading.draw(views, now, largest, textWidth, colors.primary, colors.label)
      // Small against the reading, still read at a glance.
      val flipside = Line(R.id.flipside_count, R.id.flipside_label, live.flipside, live.flipside.time.label.rawValue, 1f)
      flipside.draw(views, now, largest * FLIPSIDE_SCALE, textWidth, colors.label, colors.label)
      return views
    }

    views.setViewVisibility(R.id.reading, View.GONE)
    views.setViewVisibility(R.id.flipside, View.GONE)
    views.setViewVisibility(R.id.headline, View.VISIBLE)
    views.setViewVisibility(R.id.note, View.VISIBLE)
    views.setTextColor(R.id.headline, colors.primary)
    views.setTextColor(R.id.note, colors.secondary)
    if (place != null) {
      views.setTextViewText(R.id.headline, "—")
      views.setTextViewTextSize(R.id.headline, TypedValue.COMPLEX_UNIT_DIP, family.readingSize)
      views.setTextViewText(R.id.note, "The sun doesn’t cross the horizon here now.")
    } else {
      views.setTextViewText(R.id.headline, "Horizon Time")
      views.setTextViewTextSize(R.id.headline, TypedValue.COMPLEX_UNIT_DIP, 24f)
      views.setTextViewText(R.id.note, "Open Horizon Time & Calendar to find your sunrise.")
    }
    return views
  }

  /** A count and its label, on one line. */
  private class Line(
    val countId: Int,
    val labelId: Int,
    val count: LiveCount,
    label: String,
    val labelScale: Float,
  ) {
    // A space that a view's edge doesn't trim.
    private val label = "\u00A0$label"

    fun draw(views: RemoteViews, now: Instant, largest: Float, width: Float, countColor: Int, labelColor: Int) {
      val size = fitted(largest, width)
      // A Chronometer counts on the clock that runs from when the device
      // started, which setting the time of day doesn't move; WidgetTickReceiver
      // redraws when that happens.
      val base = SystemClock.elapsedRealtime() + (count.time.crossing.toEpochMilli() - now.toEpochMilli())
      views.setChronometerCountDown(countId, count.time.direction == HorizonDirection.COUNTDOWN)
      views.setChronometer(countId, base, count.format, true)
      views.setTextViewText(labelId, label)
      views.setTextViewTextSize(countId, TypedValue.COMPLEX_UNIT_DIP, size)
      views.setTextViewTextSize(labelId, TypedValue.COMPLEX_UNIT_DIP, size * labelScale)
      views.setTextColor(countId, countColor)
      views.setTextColor(labelId, labelColor)
    }

    /**
     * The size at which the line's widest text fits `width`, at most
     * `largest`. A widget's text can't shrink to fit as it changes, so it's
     * measured here, in the face the launcher will draw it in.
     */
    private fun fitted(largest: Float, width: Float): Float {
      val natural = (ruler.measureText(count.widest) + ruler.measureText(label) * labelScale) / RULER_SIZE
      return min(largest, width * FIT / natural)
    }
  }

  private const val RULER_SIZE = 100f

  /**
   * How much of the width a line is fitted to. The launcher rounds each view
   * up to whole pixels, and a label short of one loses its last letter.
   */
  private const val FIT = 0.97f

  /** The layout's `WidgetReading` style. */
  private val ruler =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = Typeface.create("serif", Typeface.BOLD)
      fontFeatureSettings = "tnum"
      textSize = RULER_SIZE
    }

  /** How tall a line of it stands, against its size, with the room a `TextView` leaves above and below. */
  private val lineHeight = ruler.fontMetrics.run { (bottom - top) / RULER_SIZE }

  private fun openApp(context: Context): PendingIntent =
    PendingIntent.getActivity(
      context,
      0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}
