package com.ordinaryshapes.horizoncalendar.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.text.FontFamily
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import com.ordinaryshapes.horizoncalendar.MainActivity
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizoncalendar.abbreviation
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonTime
import com.ordinaryshapes.horizontimekit.Sky
import com.ordinaryshapes.horizontimekit.SkyPoint
import com.ordinaryshapes.horizontimekit.SkyScheme
import java.time.Instant
import kotlin.math.min

/**
 * Horizon Time now, where the person is, over the site's sky: large, in the
 * bottom corner, with its flipside beneath in smaller type, and nothing else.
 * The crossings' clock times are the app's; here the sky says what the day is
 * doing, and the two readings are all the widget shows.
 *
 * It reads the app's saved place. On iOS the widget can take a fix of its own,
 * but Android gives a widget's process no location while the app isn't in the
 * foreground without asking for location all the time, which a calendar
 * doesn't need; the app saves the place each time it runs, and redraws the
 * widgets when it moves.
 */
class HorizonTimeWidget : GlanceAppWidget() {
  /** Drawn at each size it's shown at, since its sky is a picture of that size. */
  override val sizeMode = SizeMode.Exact

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val places = PlaceStore(context)
    provideContent {
      // Read so that each tick recomposes, and then the clock is read afresh.
      currentState(WidgetTicks.TICK)
      HorizonTimeContent(context, Instant.now(), places.saved())
    }
  }
}

class HorizonTimeWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = HorizonTimeWidget()

  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    super.onUpdate(context, appWidgetManager, appWidgetIds)
    WidgetTicks.schedule(context)
  }

  override fun onDisabled(context: Context) {
    super.onDisabled(context)
    WidgetTicks.schedule(context)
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
    fun of(widthDp: Float, heightDp: Float): Family =
      when {
        widthDp < 250 -> SMALL
        heightDp < 250 -> MEDIUM
        else -> LARGE
      }
  }
}

/**
 * The text's colours over the sky, from the site's preview image: its
 * foreground for the reading, the site's thinned ink for the label beside it,
 * and a grey for a note in the reading's place.
 */
private class TextColors(scheme: SkyScheme) {
  val primary: Color
  val label: Color
  val secondary: Color

  init {
    when (scheme) {
      SkyScheme.LIGHT -> {
        primary = Color(0xFF121212)
        label = primary.copy(alpha = 0.55f)
        secondary = Color(0xFF3F3F46)
      }
      SkyScheme.DARK -> {
        primary = Color(0xFFFAFAFA)
        label = primary.copy(alpha = 0.62f)
        secondary = Color(0xFFC9C9CF)
      }
    }
  }
}

/**
 * The reading's face. The site sets it in Bitter, a slab serif; the system's
 * serif is the nearest a widget has without bundling a font.
 */
private fun readingStyle(size: Float, color: Color): TextStyle =
  TextStyle(color = fixed(color), fontSize = size.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif)

/** One colour in both appearances: the sky, not the device, decides the text's. */
internal fun fixed(color: Color) = ColorProvider(day = color, night = color)

/**
 * A size that fits `characters` of the reading's face across `widthDp`, at
 * most `largest`. A widget's text can't shrink to fit, so it's sized to: the
 * serif's figures and letters average a little over half an em.
 */
private fun fitted(largest: Float, characters: Int, widthDp: Float): Float =
  min(largest, widthDp / (characters * 0.58f))

@Composable
private fun HorizonTimeContent(context: Context, now: Instant, place: HorizonCoordinates?) {
  val size = LocalSize.current
  val family = Family.of(size.width.value, size.height.value)
  // The sky's colour behind the reading, which runs from the leading edge,
  // sets the text's scheme, as the site's preview image reads it.
  val sky = place?.let { Sky.at(now, it, SkyPoint(0.3, family.textArea.centerY.toDouble())) }
  val colors = TextColors(sky?.scheme ?: SkyScheme.LIGHT)
  val background = SkyPainter.paint(context, sky, size.width.value, size.height.value, family.textArea)
  val padding = if (size.height.value < 100f) 10.dp else 16.dp
  val textWidth = size.width.value - 2 * padding.value
  val maxReading =
    if (size.height.value < 100f) min(family.readingSize, (size.height.value - 2 * padding.value) * 0.55f)
    else family.readingSize

  Box(
    GlanceModifier.fillMaxSize()
      .background(ImageProvider(background))
      .then(rounded())
      .clickable(actionStartActivity<MainActivity>())
      .padding(padding),
    contentAlignment = Alignment.BottomStart,
  ) {
    val reading = place?.let { HorizonTime.at(now, it) }
    val flipside = place?.let { HorizonTime.flipside(now, it) }
    when {
      reading != null -> Column {
        // Small widths use the two-letter abbreviation (`PR`, `TS`, …) beside
        // the time so the reading stays on one line without wrapping.
        val label = if (family == Family.SMALL) reading.label.abbreviation else reading.label.rawValue
        val labelScale = if (family == Family.SMALL) 0.55f else 1f
        val effectiveChars = reading.display.length + 1 + (label.length * labelScale).toInt().coerceAtLeast(1)
        val digits = fitted(maxReading, effectiveChars, textWidth)
        Row(verticalAlignment = Alignment.Vertical.Bottom) {
          Text(reading.display + " ", style = readingStyle(digits, colors.primary), maxLines = 1)
          Text(label, style = readingStyle(digits * labelScale, colors.label), maxLines = 1)
        }
        if (flipside != null) {
          // Small against the reading, still read at a glance.
          val small = fitted(family.readingSize * 0.4f, flipside.text.length, textWidth)
          Text(flipside.text, style = readingStyle(small, colors.label), maxLines = 1)
        }
      }
      place != null -> Column {
        Text("—", style = readingStyle(family.readingSize, colors.primary))
        Text("The sun doesn’t cross the horizon here now.", style = note(colors.secondary))
      }
      else -> Column {
        Text("Horizon Time", style = readingStyle(24f, colors.primary), maxLines = 1)
        Text("Open Horizon Time & Calendar to find your sunrise.", style = note(colors.secondary))
      }
    }
  }
}

private fun note(color: Color): TextStyle =
  TextStyle(color = fixed(color), fontSize = 12.sp, fontWeight = FontWeight.Bold)

/** The launcher's own corner radius, where Android has one for widgets (12). */
internal fun rounded(): GlanceModifier =
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    GlanceModifier.cornerRadius(android.R.dimen.system_app_widget_background_radius)
  } else {
    GlanceModifier
  }
