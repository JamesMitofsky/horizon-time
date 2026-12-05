package com.ordinaryshapes.horizoncalendar.cover

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.AttributeSet
import android.view.View
import android.view.WindowInsets
import com.ordinaryshapes.horizoncalendar.DemoMode
import com.ordinaryshapes.horizoncalendar.PlaceStore
import com.ordinaryshapes.horizoncalendar.abbreviation
import com.ordinaryshapes.horizoncalendar.widget.FrameArea
import com.ordinaryshapes.horizoncalendar.widget.SkyPainter
import com.ordinaryshapes.horizoncalendar.widget.WidgetTicks
import com.ordinaryshapes.horizontimekit.HorizonCoordinates
import com.ordinaryshapes.horizontimekit.HorizonTime
import com.ordinaryshapes.horizontimekit.Sky
import com.ordinaryshapes.horizontimekit.SkyPoint
import com.ordinaryshapes.horizontimekit.SkyScheme
import java.time.Instant
import kotlin.math.max
import kotlin.math.min

/**
 * Full-bleed Horizon Time sky and reading for the exterior cover display
 * (such as the TCL Flip 2's outer lock screen).
 *
 * Paints the site's exact sky — solar glow, paper grain, stars with cloud
 * cutouts at night, and clouds dimmed with the light — with the current
 * Horizon Time reading and its flipside anchored cleanly along the bottom.
 * Scales typography precisely against both width and height (and any visible
 * system bar insets) so readings never clip or crowd across 128×128, 240×240,
 * and 240×320 displays.
 */
class CoverScreenView @JvmOverloads constructor(
  context: Context,
  attrs: AttributeSet? = null,
) : View(context, attrs) {
  private val places = PlaceStore(context.applicationContext)
  private val handler = Handler(Looper.getMainLooper())

  /**
   * Matches the iOS app's `.system(design: .rounded)` bold with monospaced
   * digits. AOSP has no rounded system face, so Nunito (OFL) is bundled and
   * rendered at weight 800 with tabular figures (`tnum`).
   */
  private val roundedBold: Typeface =
    runCatching {
      Typeface.Builder(context.assets, "fonts/Nunito.ttf").setFontVariationSettings("'wght' 800").build()
    }.getOrNull() ?: Typeface.create("sans-serif", Typeface.BOLD)

  private fun roundedPaint() =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = roundedBold
      fontFeatureSettings = "tnum"
    }

  private val primaryPaint = roundedPaint()
  private val labelPaint = roundedPaint()
  private val secondaryPaint = roundedPaint()
  private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

  private var skyBitmap: Bitmap? = null
  private var lastKey: RenderKey? = null

  private var momentOverride: Instant? = null
  private var placeOverride: HorizonCoordinates? = null

  private val tickRunnable = Runnable {
    refresh()
    scheduleNextTick()
  }

  /** Optional fixed moment/place for previewing different times of day; pass nulls for live time. */
  fun setOverride(moment: Instant?, place: HorizonCoordinates?) {
    momentOverride = moment
    placeOverride = place
    refresh()
    scheduleNextTick()
  }

  /** Recomputes the current Horizon Time and sky immediately. */
  fun refresh() {
    lastKey = null
    invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    refresh()
    scheduleNextTick()
  }

  override fun onDetachedFromWindow() {
    handler.removeCallbacks(tickRunnable)
    skyBitmap?.recycle()
    skyBitmap = null
    lastKey = null
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    lastKey = null
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val w = width
    val h = height
    if (w <= 0 || h <= 0) return

    val now = currentMoment()
    val place = currentPlace()
    val density = resources.displayMetrics.density.coerceAtLeast(0.75f)
    val widthDp = w / density
    val heightDp = h / density
    val insets = safeBarInsets()
    val minDim = min(w, h).toFloat()
    val padX = max(8f, minDim * 0.08f)
    val padLeft = padX + insets.left
    val padRight = padX + insets.right
    val padBottom = max(8f, h * 0.08f) + insets.bottom
    val insetShift = (insets.bottom / h.toFloat()).coerceIn(0f, 0.22f)
    val textTop = (TEXT_AREA.y - insetShift).coerceIn(0.34f, TEXT_AREA.y)
    val textArea = FrameArea(TEXT_AREA.x, textTop, TEXT_AREA.width, 1f - textTop)

    val sky = place?.let { Sky.at(now, it, SkyPoint(0.3, textArea.centerY.toDouble())) }
    val reading = place?.let { HorizonTime.at(now, it) }
    val flipside = place?.let { HorizonTime.flipside(now, it) }

    val key =
      RenderKey(
        width = w,
        height = h,
        epochMinute = now.epochSecond / 60L,
        latBits = place?.latitude?.toRawBits() ?: 0L,
        lonBits = place?.longitude?.toRawBits() ?: 0L,
        hasPlace = place != null,
      )
    if (key != lastKey || skyBitmap == null) {
      skyBitmap?.recycle()
      // Keep a lively star field even on compact 128×128 / 240×320 cover screens.
      val areaDp = (widthDp * heightDp).toDouble()
      val starArea = min(WIDGET_STAR_AREA, max(COMPACT_STAR_AREA, areaDp / TARGET_MIN_STARS))
      skyBitmap =
        SkyPainter.paintPixels(
          context = context,
          sky = sky,
          widthPx = w,
          heightPx = h,
          density = density,
          widthDp = widthDp,
          heightDp = heightDp,
          textArea = textArea,
          starArea = starArea,
        )
      lastKey = key
    }

    skyBitmap?.let { canvas.drawBitmap(it, 0f, 0f, bitmapPaint) }

    val scheme = sky?.scheme ?: SkyScheme.LIGHT
    val primaryColor: Int
    val labelColor: Int
    val secondaryColor: Int
    when (scheme) {
      SkyScheme.LIGHT -> {
        primaryColor = 0xFF121212.toInt()
        labelColor = 0x8C121212.toInt()
        secondaryColor = 0xFF3F3F46.toInt()
      }
      SkyScheme.DARK -> {
        primaryColor = 0xFFFAFAFA.toInt()
        labelColor = 0x9EFAFAFA.toInt()
        secondaryColor = 0xFFC9C9CF.toInt()
      }
    }
    primaryPaint.color = primaryColor
    labelPaint.color = labelColor
    secondaryPaint.color = secondaryColor

    val availableWidth = max(1f, w - padLeft - padRight)
    val maxTextHeight = max(24f, (h - padBottom - insets.top) * 0.46f)

    when {
      reading != null -> {
        // Use the two-letter label (`PR`, `TS`, `PS`, `TR`) on compact cover displays
        // (matching iOS's small widget) so the digits stay large and legible at a glance.
        val compact = w <= 300 || widthDp < 250f
        val digitsText = reading.display
        val labelText = if (compact) reading.label.abbreviation else reading.label.rawValue
        val labelScale = if (compact) 0.50f else 0.72f

        val flipText =
          flipside?.let { fs ->
            if (w < 180) "${fs.display} ${fs.label.abbreviation}" else fs.text
          }

        // Fit primary reading to both availableWidth and maxTextHeight.
        var digitsSize = min(h * 0.27f, availableWidth * 0.44f)
        digitsSize = fitPrimaryLine(digitsText, labelText, labelScale, digitsSize, availableWidth)

        var flipSize =
          if (flipText != null) {
            fitSingleLine(secondaryPaint, flipText, digitsSize * 0.40f, availableWidth)
          } else {
            0f
          }

        // Guarantee the combined two-line block stays inside the lower text band.
        val blockHeight = measureBlockHeight(digitsSize, flipSize, hasFlip = flipText != null)
        if (blockHeight > maxTextHeight && blockHeight > 0f) {
          val ratio = maxTextHeight / blockHeight
          digitsSize = max(10f, digitsSize * ratio)
          flipSize = if (flipText != null) max(8f, flipSize * ratio) else 0f
        }

        primaryPaint.textSize = digitsSize
        labelPaint.textSize = digitsSize * labelScale
        secondaryPaint.textSize = flipSize

        val primaryMetrics = primaryPaint.fontMetrics
        val flipMetrics = secondaryPaint.fontMetrics
        val gap = if (flipText != null) max(2f, digitsSize * 0.06f) else 0f

        val flipBaseline = h - padBottom - flipMetrics.descent
        val primaryBaseline =
          if (flipText != null) {
            flipBaseline + flipMetrics.ascent - gap - primaryMetrics.descent
          } else {
            h - padBottom - primaryMetrics.descent
          }

        val spaceWidth = primaryPaint.measureText(" ") * 0.65f
        val digitsWidth = primaryPaint.measureText(digitsText)
        canvas.drawText(digitsText, padLeft, primaryBaseline, primaryPaint)
        canvas.drawText(labelText, padLeft + digitsWidth + spaceWidth, primaryBaseline, labelPaint)

        if (flipText != null) {
          secondaryPaint.color = labelColor
          canvas.drawText(flipText, padLeft, flipBaseline, secondaryPaint)
        }
      }
      place != null -> {
        primaryPaint.textSize = min(h * 0.24f, availableWidth * 0.35f)
        val note = "No crossing"
        secondaryPaint.textSize = fitSingleLine(secondaryPaint, note, minDim * 0.10f, availableWidth)
        val noteMetrics = secondaryPaint.fontMetrics
        val primaryMetrics = primaryPaint.fontMetrics
        val noteBaseline = h - padBottom - noteMetrics.descent
        val primaryBaseline = noteBaseline + noteMetrics.ascent - 4f - primaryMetrics.descent
        canvas.drawText("—", padLeft, primaryBaseline, primaryPaint)
        canvas.drawText(note, padLeft, noteBaseline, secondaryPaint)
      }
      else -> {
        val title = "Horizon Time"
        val hint = "Open app for sunrise"
        primaryPaint.textSize = fitSingleLine(primaryPaint, title, minDim * 0.16f, availableWidth)
        secondaryPaint.textSize = fitSingleLine(secondaryPaint, hint, minDim * 0.095f, availableWidth)
        val hintMetrics = secondaryPaint.fontMetrics
        val titleMetrics = primaryPaint.fontMetrics
        val hintBaseline = h - padBottom - hintMetrics.descent
        val titleBaseline = hintBaseline + hintMetrics.ascent - 4f - titleMetrics.descent
        canvas.drawText(title, padLeft, titleBaseline, primaryPaint)
        canvas.drawText(hint, padLeft, hintBaseline, secondaryPaint)
      }
    }
  }

  private fun measureBlockHeight(digitsSize: Float, flipSize: Float, hasFlip: Boolean): Float {
    primaryPaint.textSize = digitsSize
    val p = primaryPaint.fontMetrics
    val primaryH = p.descent - p.ascent
    if (!hasFlip) return primaryH
    secondaryPaint.textSize = flipSize
    val f = secondaryPaint.fontMetrics
    val flipH = f.descent - f.ascent
    return primaryH + max(2f, digitsSize * 0.06f) + flipH
  }

  /** Iteratively fits `digits` + `label` inside `maxWidth` so hinting/kerning never overflows. */
  private fun fitPrimaryLine(
    digits: String,
    label: String,
    labelScale: Float,
    maxSize: Float,
    maxWidth: Float,
  ): Float {
    var size = max(10f, maxSize)
    repeat(3) {
      primaryPaint.textSize = size
      labelPaint.textSize = size * labelScale
      val measured =
        primaryPaint.measureText(digits) + primaryPaint.measureText(" ") * 0.65f + labelPaint.measureText(label)
      if (measured <= maxWidth || measured <= 0f) return size
      size = max(10f, size * (maxWidth / measured) * 0.985f)
    }
    return size
  }

  private fun fitSingleLine(paint: Paint, text: String, maxSize: Float, maxWidth: Float): Float {
    var size = max(8f, maxSize)
    repeat(3) {
      paint.textSize = size
      val measured = paint.measureText(text)
      if (measured <= maxWidth || measured <= 0f) return size
      size = max(8f, size * (maxWidth / measured) * 0.985f)
    }
    return size
  }

  private fun safeBarInsets(): SafeInsets {
    val root = rootWindowInsets ?: return SafeInsets.ZERO
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val bars = root.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      SafeInsets(bars.left.toFloat(), bars.top.toFloat(), bars.right.toFloat(), bars.bottom.toFloat())
    } else {
      @Suppress("DEPRECATION")
      SafeInsets(
        root.systemWindowInsetLeft.toFloat(),
        root.systemWindowInsetTop.toFloat(),
        root.systemWindowInsetRight.toFloat(),
        root.systemWindowInsetBottom.toFloat(),
      )
    }
  }

  private fun currentMoment(): Instant = momentOverride ?: DemoMode.now ?: Instant.now()

  private fun currentPlace(): HorizonCoordinates? =
    placeOverride ?: (if (DemoMode.isOn) DemoMode.coordinates else null) ?: places.saved()

  private fun scheduleNextTick() {
    handler.removeCallbacks(tickRunnable)
    if (momentOverride != null || !isAttachedToWindow) return
    val now = Instant.now()
    val next = WidgetTicks.nextChange(currentPlace(), now)
    val delayMs =
      if (next != null) {
        (next.toEpochMilli() - now.toEpochMilli() + 250L).coerceIn(1_000L, 5 * 60_000L)
      } else {
        60_000L
      }
    handler.postDelayed(tickRunnable, delayMs)
  }

  private data class SafeInsets(val left: Float, val top: Float, val right: Float, val bottom: Float) {
    companion object {
      val ZERO = SafeInsets(0f, 0f, 0f, 0f)
    }
  }

  private data class RenderKey(
    val width: Int,
    val height: Int,
    val epochMinute: Long,
    val latBits: Long,
    val lonBits: Long,
    val hasPlace: Boolean,
  )

  private companion object {
    val TEXT_AREA = FrameArea(0f, 0.56f, 0.94f, 0.44f)
    const val WIDGET_STAR_AREA = 2_400.0
    const val COMPACT_STAR_AREA = 650.0
    const val TARGET_MIN_STARS = 18.0
  }
}
