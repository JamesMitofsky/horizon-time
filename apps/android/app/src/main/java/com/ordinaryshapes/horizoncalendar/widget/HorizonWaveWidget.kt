package com.ordinaryshapes.horizoncalendar.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.text.FontFamily
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import com.ordinaryshapes.horizoncalendar.MainActivity
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonCrossing
import com.ordinaryshapes.horizontimekit.SunPhase
import java.time.Instant
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The sun's cycle as a wave through the horizon, with a dot where now is: a
 * crest for the middle of the day, a trough for the middle of the night, and a
 * mark on the horizon at the crossing Horizon Time counts from or to. Made for
 * StandBy on iOS, so drawn on black, as StandBy shows it, and edge to edge, as
 * a horizon runs off both sides.
 */
class HorizonWaveWidget : GlanceAppWidget() {
  override val sizeMode = SizeMode.Exact

  override suspend fun provideGlance(context: Context, id: GlanceId) {
    val places = PlaceStore(context)
    provideContent {
      currentState(WidgetTicks.TICK)
      HorizonWaveContent(Instant.now(), places.saved())
    }
  }
}

class HorizonWaveWidgetReceiver : GlanceAppWidgetReceiver() {
  override val glanceAppWidget: GlanceAppWidget = HorizonWaveWidget()

  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    super.onUpdate(context, appWidgetManager, appWidgetIds)
    WidgetTicks.schedule(context)
  }

  override fun onDisabled(context: Context) {
    super.onDisabled(context)
    WidgetTicks.schedule(context)
  }
}

/**
 * One cycle of a sine, with the crossing the reading names in the middle: a
 * sunset with the day to its left and the night to its right, or a sunrise
 * the other way round. Each half of the sun's cycle takes half the width,
 * whatever its length, so the crests fall at the middle of the day and of the
 * night, exactly where the reading turns from counting up from one crossing to
 * counting down to the next. That's where the wave turns over to centre the
 * next crossing, and the dot, which never strays more than a quarter of the
 * width from the middle, steps from one crest to the other.
 */
private class Wave(phase: SunPhase, now: Instant) {
  /** The crossing in the middle. */
  val crossing: HorizonCrossing

  /** Where now is, as a fraction of the width: 0.25–0.75. */
  val now: Double

  init {
    val progress = phase.progress(now)
    // The nearer crossing, as the reading names it: a tie goes to the one just passed.
    if (progress <= 0.5) {
      crossing = phase.startCrossing
      this.now = 0.5 + progress / 2
    } else {
      crossing = phase.endCrossing
      this.now = 0.5 - (1 - progress) / 2
    }
  }

  /** The point on the wave at `x`, a fraction of the width, in a frame `width` by `height`. */
  fun point(x: Double, width: Float, height: Float): Pair<Float, Float> {
    val up = sin(2 * PI * x) * (if (crossing == HorizonCrossing.SUNSET) 1 else -1)
    return (x * width).toFloat() to (height * (0.5 - AMPLITUDE * up)).toFloat()
  }

  companion object {
    /** The wave's height either side of the horizon, as a fraction of the widget's. */
    const val AMPLITUDE = 0.28

    /** Enough straight steps that none shows as a corner at a widget's size. */
    const val STEPS = 120
  }
}

/**
 * The sketch's colours: a grey line, a paler mark on the horizon and a teal
 * dot. iOS's StandBy and Lock Screen draw everything in one tint; an Android
 * home screen draws the widget as it is, so it keeps them.
 */
private object WaveColors {
  val line = Color(0xFFC7C7C7)
  val horizon = Color(0xFFE6E6E6)
  val dot = Color(0xFF3D8C8F)
}

@Composable
private fun HorizonWaveContent(now: Instant, place: HorizonCoordinates?) {
  val size = LocalSize.current
  val phase = place?.let { SunPhase.containing(now, it) }
  Box(
    GlanceModifier.fillMaxSize()
      .background(fixed(Color.Black))
      .then(rounded())
      .clickable(actionStartActivity<MainActivity>()),
    contentAlignment = Alignment.BottomStart,
  ) {
    if (phase != null) {
      Image(
        ImageProvider(paintWave(Wave(phase, now), size.width.value, size.height.value)),
        contentDescription = null,
        modifier = GlanceModifier.fillMaxSize(),
        contentScale = ContentScale.FillBounds,
      )
    } else {
      Column(GlanceModifier.padding(16.dp)) {
        if (place == null) {
          Text(
            "Horizon Time",
            style =
              TextStyle(
                color = fixed(WaveColors.horizon),
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Serif,
              ),
            maxLines = 1,
          )
          Text("Open Horizon Time & Calendar to find your sunrise.", style = waveNote())
        } else {
          Text("The sun doesn’t cross the horizon here now.", style = waveNote())
        }
      }
    }
  }
}

private fun waveNote(): TextStyle =
  TextStyle(color = fixed(WaveColors.line), fontSize = 12.sp, fontWeight = FontWeight.Bold)

/** The line, the mark on the horizon and the dot, at no more than two pixels a dp, on a clear ground. */
private fun paintWave(wave: Wave, widthDp: Float, heightDp: Float): Bitmap {
  val scale = min(android.content.res.Resources.getSystem().displayMetrics.density, 2f)
  val width = max(1, (widthDp * scale).roundToInt())
  val height = max(1, (heightDp * scale).roundToInt())
  val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val w = width.toFloat()
  val h = height.toFloat()

  val path = Path()
  for (step in 0..Wave.STEPS) {
    val (x, y) = wave.point(step.toDouble() / Wave.STEPS, w, h)
    if (step == 0) path.moveTo(x, y) else path.lineTo(x, y)
  }
  canvas.drawPath(
    path,
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 2 * scale
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      color = WaveColors.line.toArgb()
    },
  )

  val (hx, hy) = wave.point(0.5, w, h)
  val mark = RectF(hx - 8 * scale, hy - 0.75f * scale, hx + 8 * scale, hy + 0.75f * scale)
  canvas.drawRoundRect(mark, mark.height() / 2, mark.height() / 2, Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = WaveColors.horizon.toArgb()
  })

  val (dx, dy) = wave.point(wave.now, w, h)
  canvas.drawCircle(
    dx,
    dy,
    5 * scale,
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = WaveColors.dot.toArgb()
      // Its glow, as iOS's shadow of the dot's own colour.
      setShadowLayer(3 * scale, 0f, 0f, WaveColors.dot.copy(alpha = 0.6f).toArgb())
    },
  )
  return bitmap
}
