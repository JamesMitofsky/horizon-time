package com.ordinaryshapes.horizoncalendar.clock

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.AttributeSet
import android.view.View
import android.view.WindowInsets
import androidx.core.content.ContextCompat
import com.ordinaryshapes.horizoncalendar.DemoMode
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizoncalendar.widget.WidgetTicks
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonCrossing
import com.ordinaryshapes.horizontimekit.HorizonTime
import com.ordinaryshapes.horizontimekit.HorizonWave
import com.ordinaryshapes.horizontimekit.Sky
import com.ordinaryshapes.horizontimekit.SkyScheme
import java.time.Instant
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Horizon Time as a clock to leave on in a room: the reading large, its
 * flipside beneath, and above them the sun's cycle as a wave through the
 * horizon, as the iOS wave widget draws it, with a dot for now.
 *
 * Drawn for reflective monochrome panels such as the Daylight DC-1's: in
 * greys alone, since colour on such a panel is only its brightness and the
 * site's sky turns to mud; ink on paper by day, when the panel lights itself
 * from the room; and dim grey on black at night, when dark pixels hold back
 * the backlight. Nothing moves between the reading's changes, so the panel
 * redraws about once a minute.
 */
class ClockView @JvmOverloads constructor(
  context: Context,
  attrs: AttributeSet? = null,
) : View(context, attrs) {
  private val places = PlaceStore(context.applicationContext)
  private val handler = Handler(Looper.getMainLooper())

  /** The bundled rounded face the cover screen and widgets use, at the weight given. */
  private fun nunito(weight: Int): Typeface =
    runCatching {
      Typeface.Builder(context.assets, "fonts/Nunito.ttf").setFontVariationSettings("'wght' $weight").build()
    }.getOrNull() ?: Typeface.create("sans-serif", Typeface.BOLD)

  private val digitsPaint = textPaint(nunito(800))
  private val labelPaint = textPaint(nunito(700))
  private val flipsidePaint = textPaint(nunito(700))
  private val linePaint =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }
  private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val wavePath = Path()
  private val nightPath = Path()

  private var momentOverride: Instant? = null
  private var placeOverride: HorizonCoordinates? = null
  private var faceOverride: ClockFace? = null

  private val tick = Runnable {
    invalidate()
    scheduleNextTick()
  }

  /** The clock moved under the reading: draw it again and count to the new next change. */
  private val clockChanged =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) = refresh()
    }

  /** A fixed moment, place or face, for previews; nulls for the live ones. */
  fun setOverride(moment: Instant?, place: HorizonCoordinates?, face: ClockFace?) {
    momentOverride = moment
    placeOverride = place
    faceOverride = face
    refresh()
  }

  /** Draws now, and sets the next redraw from now. */
  fun refresh() {
    invalidate()
    scheduleNextTick()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val filter =
      IntentFilter().apply {
        addAction(Intent.ACTION_TIME_CHANGED)
        addAction(Intent.ACTION_TIMEZONE_CHANGED)
      }
    // System broadcasts reach a receiver that isn't exported.
    ContextCompat.registerReceiver(context, clockChanged, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    refresh()
  }

  override fun onDetachedFromWindow() {
    handler.removeCallbacks(tick)
    context.unregisterReceiver(clockChanged)
    super.onDetachedFromWindow()
  }

  /** Back on screen after time away, the reading may be several changes on. */
  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    if (visibility == VISIBLE) refresh() else handler.removeCallbacks(tick)
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val w = width.toFloat()
    val h = height.toFloat()
    if (w <= 0f || h <= 0f) return

    val now = currentMoment()
    val place = currentPlace()
    val ink = Ink.of(face(now, place))
    canvas.drawColor(ink.paper)

    // A few pixels' drift a minute, round a three-by-three grid, so nothing
    // sits on the same pixels for hours: the DC-1's LCD doesn't mind, but a
    // phone's OLED left on a charger overnight would keep the image.
    val minDim = min(w, h)
    val drift = max(1f, (minDim * DRIFT).roundToInt().toFloat())
    val step = Math.floorMod(now.epochSecond / 60, 9L).toInt()
    val dx = (step % 3 - 1) * drift
    val dy = (step / 3 - 1) * drift
    canvas.save()
    canvas.translate(dx, dy)

    val insets = safeInsets()
    val margin = minDim * MARGIN
    val left = margin + insets.left
    val right = w - margin - insets.right
    val top = margin + insets.top
    val bottom = h - margin - insets.bottom
    val contentWidth = max(1f, right - left)
    val contentHeight = max(1f, bottom - top)

    val reading = place?.let { HorizonTime.at(now, it) }
    val wave = place?.let { HorizonWave.at(now, it) }
    if (reading != null && wave != null) {
      val flipside = HorizonTime.flipside(now, place)
      val textTop = drawReading(canvas, ink, reading, flipside, left, contentWidth, bottom, contentHeight)
      // The wave takes the room above the reading, centred in it, no taller
      // than suits its width.
      val room = textTop - top - minDim * GAP
      val bandHeight = min(room, contentWidth * MAX_WAVE_ASPECT)
      if (bandHeight > minDim * 0.08f) {
        val horizon = top + room / 2
        drawWave(canvas, ink, wave, horizon, bandHeight, -drift, w + drift, minDim)
      }
    } else {
      val title: String
      val note: String
      if (place == null) {
        title = "Horizon Time"
        note = "Open Horizon Time & Calendar to find your sunrise."
      } else {
        title = "—"
        note = "The sun doesn’t cross the horizon here now."
      }
      drawMessage(canvas, ink, title, note, left, contentWidth, top, contentHeight)
    }
    canvas.restore()
  }

  /**
   * The reading over its flipside, centred and anchored to the foot, as
   * large as the width and a share of the height allow. Returns where the
   * block's top is.
   */
  private fun drawReading(
    canvas: Canvas,
    ink: Ink,
    reading: HorizonTime,
    flipside: HorizonTime?,
    left: Float,
    width: Float,
    bottom: Float,
    height: Float,
  ): Float {
    val digits = reading.display
    val label = reading.label.rawValue
    val flip = flipside?.text

    // Shrunk to the width, measured again each time since hinting doesn't
    // scale text exactly.
    var size = min(height * MAX_DIGITS_HEIGHT, width * 0.4f)
    var attempts = 0
    while (attempts++ < 4) {
      setReadingSizes(size)
      val measured = readingWidth(digits, label)
      if (measured <= width) break
      size *= width / measured * 0.98f
    }
    setReadingSizes(size)

    digitsPaint.color = ink.reading
    labelPaint.color = ink.quiet
    flipsidePaint.color = ink.quiet

    val digitsMetrics = digitsPaint.fontMetrics
    val flipMetrics = flipsidePaint.fontMetrics
    val flipBaseline = bottom - flipMetrics.descent
    val readingBaseline =
      if (flip != null) flipBaseline + flipMetrics.ascent - size * 0.08f - digitsMetrics.descent
      else bottom - digitsMetrics.descent

    val centre = left + width / 2
    val readingStart = centre - readingWidth(digits, label) / 2
    canvas.drawText(digits, readingStart, readingBaseline, digitsPaint)
    canvas.drawText(label, readingStart + digitsPaint.measureText(digits) + space(), readingBaseline, labelPaint)
    if (flip != null) {
      canvas.drawText(flip, centre - flipsidePaint.measureText(flip) / 2, flipBaseline, flipsidePaint)
    }
    // Where the digits' capitals and figures start, not the font's ascent,
    // which leaves room for accents the reading never has.
    return readingBaseline - digitsPaint.textSize * CAP_HEIGHT
  }

  private fun setReadingSizes(size: Float) {
    digitsPaint.textSize = size
    labelPaint.textSize = size * LABEL_SCALE
    flipsidePaint.textSize = size * FLIPSIDE_SCALE
  }

  private fun space(): Float = digitsPaint.measureText(" ") * 0.6f

  private fun readingWidth(digits: String, label: String): Float =
    digitsPaint.measureText(digits) + space() + labelPaint.measureText(label)

  /**
   * One cycle of the wave across the whole width, running off both sides as
   * a horizon does; the horizon as a rule; the night's lobe shaded, the one
   * area of tone on the face; a tick where the crossing the reading names
   * is; and the sun, ringed in the paper's colour so it parts from the line.
   */
  private fun drawWave(
    canvas: Canvas,
    ink: Ink,
    wave: HorizonWave,
    horizon: Float,
    bandHeight: Float,
    fromX: Float,
    toX: Float,
    minDim: Float,
  ) {
    val w = width.toFloat()
    val sunRadius = max(5f, minDim * SUN_RADIUS)
    val amplitude = bandHeight / 2 - sunRadius * 1.6f
    if (amplitude <= 0f) return
    fun y(x: Float) = horizon - amplitude * wave.height((x / w).toDouble()).toFloat()

    // The night's half of the width: right of a sunset, left of a sunrise.
    val nightFrom = if (wave.crossing == HorizonCrossing.SUNSET) w / 2 else 0f
    val nightTo = if (wave.crossing == HorizonCrossing.SUNSET) w else w / 2
    nightPath.rewind()
    nightPath.moveTo(nightFrom, horizon)
    for (i in 0..WAVE_STEPS) {
      val x = nightFrom + (nightTo - nightFrom) * i / WAVE_STEPS
      nightPath.lineTo(x, y(x))
    }
    nightPath.close()
    fillPaint.color = ink.night
    canvas.drawPath(nightPath, fillPaint)

    linePaint.color = ink.horizon
    linePaint.strokeWidth = max(1f, minDim * 0.0018f)
    canvas.drawLine(fromX, horizon, toX, horizon, linePaint)
    linePaint.strokeWidth = max(2f, minDim * 0.004f)
    val crossingTick = bandHeight * 0.07f
    canvas.drawLine(w / 2, horizon - crossingTick, w / 2, horizon + crossingTick, linePaint)

    wavePath.rewind()
    for (i in 0..WAVE_STEPS) {
      val x = fromX + (toX - fromX) * i / WAVE_STEPS
      if (i == 0) wavePath.moveTo(x, y(x)) else wavePath.lineTo(x, y(x))
    }
    linePaint.color = ink.line
    linePaint.strokeWidth = max(2f, minDim * 0.0045f)
    canvas.drawPath(wavePath, linePaint)

    val sunX = (wave.now * w).toFloat()
    val sunY = y(sunX)
    fillPaint.color = ink.paper
    canvas.drawCircle(sunX, sunY, sunRadius * 1.45f, fillPaint)
    fillPaint.color = ink.sun
    canvas.drawCircle(sunX, sunY, sunRadius, fillPaint)
  }

  private fun drawMessage(
    canvas: Canvas,
    ink: Ink,
    title: String,
    note: String,
    left: Float,
    width: Float,
    top: Float,
    height: Float,
  ) {
    digitsPaint.color = ink.reading
    flipsidePaint.color = ink.quiet
    digitsPaint.textSize = fit(digitsPaint, title, min(height * 0.16f, width * 0.12f), width)
    flipsidePaint.textSize = fit(flipsidePaint, note, digitsPaint.textSize * 0.32f, width)
    val centre = left + width / 2
    val middle = top + height / 2
    canvas.drawText(title, centre - digitsPaint.measureText(title) / 2, middle, digitsPaint)
    val noteBaseline = middle + flipsidePaint.textSize * 1.6f
    canvas.drawText(note, centre - flipsidePaint.measureText(note) / 2, noteBaseline, flipsidePaint)
  }

  private fun fit(paint: Paint, text: String, size: Float, width: Float): Float {
    paint.textSize = size
    val measured = paint.measureText(text)
    return if (measured <= width) size else size * width / measured * 0.98f
  }

  private fun face(now: Instant, place: HorizonCoordinates?): ClockFace {
    val face = faceOverride ?: ClockPreferences.face(context)
    if (face != ClockFace.AUTOMATIC) return face
    // The site's own turn from a light sky to a dark one.
    val scheme = place?.let { Sky.at(now, it).scheme } ?: SkyScheme.LIGHT
    return if (scheme == SkyScheme.DARK) ClockFace.NIGHT else ClockFace.PAPER
  }

  private fun currentMoment(): Instant = momentOverride ?: DemoMode.now ?: Instant.now()

  private fun currentPlace(): HorizonCoordinates? =
    placeOverride ?: (if (DemoMode.isOn) DemoMode.coordinates else null) ?: places.saved()

  /**
   * At the next change of either reading, a quarter second late so it's
   * past. Never more than a minute ahead, so a new place, a new face or the
   * sky's turn shows within one.
   */
  private fun scheduleNextTick() {
    handler.removeCallbacks(tick)
    if (momentOverride != null || !isAttachedToWindow) return
    val now = Instant.now()
    val next = WidgetTicks.nextChange(currentPlace(), now)
    val delay =
      if (next != null) (next.toEpochMilli() - now.toEpochMilli() + 250L).coerceIn(1_000L, 60_000L) else 60_000L
    handler.postDelayed(tick, delay)
  }

  private fun safeInsets(): Insets {
    val root = rootWindowInsets ?: return Insets(0f, 0f, 0f, 0f)
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val i = root.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      Insets(i.left.toFloat(), i.top.toFloat(), i.right.toFloat(), i.bottom.toFloat())
    } else {
      @Suppress("DEPRECATION")
      Insets(
        root.systemWindowInsetLeft.toFloat(),
        root.systemWindowInsetTop.toFloat(),
        root.systemWindowInsetRight.toFloat(),
        root.systemWindowInsetBottom.toFloat(),
      )
    }
  }

  private data class Insets(val left: Float, val top: Float, val right: Float, val bottom: Float)

  /**
   * A face's greys, opaque throughout, so a monochrome panel shows each as
   * one level rather than blending translucent ink into whatever's beneath.
   */
  private data class Ink(
    val paper: Int,
    val reading: Int,
    val quiet: Int,
    val line: Int,
    val horizon: Int,
    val night: Int,
    val sun: Int,
  ) {
    companion object {
      /** Full black on white: the panel's widest contrast, in room light. */
      private val PAPER =
        Ink(
          paper = 0xFFFFFFFF.toInt(),
          reading = 0xFF000000.toInt(),
          quiet = 0xFF555555.toInt(),
          line = 0xFF000000.toInt(),
          horizon = 0xFF7A7A7A.toInt(),
          night = 0xFFDDDDDD.toInt(),
          sun = 0xFF000000.toInt(),
        )

      /**
       * Nothing brighter than mid-grey on black, so the backlight shows
       * through as little as reading across a dark room allows.
       */
      private val NIGHT =
        Ink(
          paper = 0xFF000000.toInt(),
          reading = 0xFF8C8C8C.toInt(),
          quiet = 0xFF4E4E4E.toInt(),
          line = 0xFF4E4E4E.toInt(),
          horizon = 0xFF333333.toInt(),
          night = 0xFF141414.toInt(),
          sun = 0xFFA6A6A6.toInt(),
        )

      fun of(face: ClockFace): Ink = if (face == ClockFace.NIGHT) NIGHT else PAPER
    }
  }

  private companion object {
    /** The margin round the face, as a share of its shorter side. */
    const val MARGIN = 0.07f
    /** The space between the wave and the reading, likewise. */
    const val GAP = 0.04f
    /** The drift each minute, likewise: about five pixels on the DC-1's 1200. */
    const val DRIFT = 0.004f
    /** The sun's radius, likewise. */
    const val SUN_RADIUS = 0.016f
    /** The digits' size at most, as a share of the height inside the margins. */
    const val MAX_DIGITS_HEIGHT = 0.3f
    /** The label beside the digits, and the flipside beneath, against the digits' size. */
    const val LABEL_SCALE = 0.42f
    const val FLIPSIDE_SCALE = 0.26f
    /** Nunito's cap height, as a share of its size. */
    const val CAP_HEIGHT = 0.705f
    /** The wave's band at most, as a share of the width: about the iOS widget's proportions. */
    const val MAX_WAVE_ASPECT = 0.42f
    const val WAVE_STEPS = 240

    fun textPaint(typeface: Typeface) =
      Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
        this.typeface = typeface
        // Tabular figures, so the reading doesn't shift as its digits change.
        fontFeatureSettings = "tnum"
      }
  }
}
