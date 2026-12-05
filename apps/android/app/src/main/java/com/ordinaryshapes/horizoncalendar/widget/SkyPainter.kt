package com.ordinaryshapes.horizoncalendar.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.util.LruCache
import com.ordinaryshapes.horizontimekit.Sky
import com.ordinaryshapes.horizontimekit.SkyCloud
import com.ordinaryshapes.horizontimekit.SkyColor
import com.ordinaryshapes.horizontimekit.SkyStar
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A rectangle as fractions of a frame, from its top-left corner. */
data class FrameArea(val x: Float, val y: Float, val width: Float, val height: Float) {
  val centerY: Float
    get() = y + height / 2

  fun contains(px: Double, py: Double): Boolean = px >= x && px < x + width && py >= y && py < y + height
}

/**
 * The site's sky behind the widget (apps/web/src/lib/sky.ts, ported as the
 * kit's `Sky`), painted as the site paints it and as the iOS widget's
 * `SkyBackground` draws it: a glow round the sun's place in the frame, the
 * sky's dome squashed to fit it, under the paper's grain; by night the stars,
 * each cloud covering the ones behind it; and the clouds, dimmed with the
 * light. The widget holds still, so it is the frame a still image of the
 * site's sky shows: each cloud where its drift has it when the sky appears,
 * each star at the peak of its twinkle.
 *
 * The images are the site's own (`apps/web/src/assets/sky`), which the build
 * takes as the app's assets, so the two never drift apart.
 */
object SkyPainter {
  /**
   * Points of sky to each star. A small widget shows the whole sky, as a
   * phone's screen does on the site, so it holds about as many stars as the
   * site shows on a phone, which at the site's own density would leave it one
   * or two.
   */
  private const val STAR_AREA = 2_400.0

  /**
   * How much more of each cloud's opacity the widget shows than the site. The
   * site's clouds are a pale wash over a whole screen; at a widget's size a
   * wash reads as nothing, so the widget draws each cloud's shape in white,
   * nearer to opaque. The site's own opacities still set the clouds' order,
   * and `Sky.clouds` still fades them into the night.
   */
  private const val CLOUD_GAIN = 1.8

  /**
   * A widget's bitmap is sent to the launcher in full, so it's painted at no
   * more than two pixels a dp: sharp at a glance, and well inside what a
   * launcher will take.
   */
  private const val MAX_SCALE = 2f

  /** The sky `widthDp` by `heightDp`, or the site's plain white ground where there's no sky yet. */
  fun paint(
    context: Context,
    sky: Sky?,
    widthDp: Float,
    heightDp: Float,
    textArea: FrameArea,
    density: Float = context.resources.displayMetrics.density,
    maxScale: Float = MAX_SCALE,
    starArea: Double = STAR_AREA,
  ): Bitmap {
    val scale = min(density, maxScale)
    val width = max(1, (widthDp * scale).roundToInt())
    val height = max(1, (heightDp * scale).roundToInt())
    return paintPixels(context, sky, width, height, scale, widthDp, heightDp, textArea, starArea)
  }

  /** Paints the sky at an exact pixel size, used by full-screen cover and lock displays. */
  fun paintPixels(
    context: Context,
    sky: Sky?,
    widthPx: Int,
    heightPx: Int,
    density: Float,
    widthDp: Float = widthPx / max(density, 0.5f),
    heightDp: Float = heightPx / max(density, 0.5f),
    textArea: FrameArea = FrameArea(0f, 0f, 0f, 0f),
    starArea: Double = STAR_AREA,
  ): Bitmap {
    val width = max(1, widthPx)
    val height = max(1, heightPx)
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val w = width.toFloat()
    val h = height.toFloat()

    paintGround(canvas, sky, w, h)
    image(context, "paper-noise", null)?.let { paper ->
      // One pixel of the image to a dp, as the site's CSS draws it.
      val shader = BitmapShader(paper, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
      shader.setLocalMatrix(Matrix().apply { setScale(density, density) })
      canvas.drawRect(0f, 0f, w, h, Paint().apply { this.shader = shader })
    }
    if (sky != null) {
      if (sky.stars > 0) paintStars(context, canvas, sky, w, h, density, widthDp, heightDp, textArea, starArea)
      paintClouds(context, canvas, sky, w, h)
    }
    return bitmap
  }

  /**
   * The glow: an ellipse filling the frame as the site's `ellipse R R` does,
   * its radii fractions of the frame's width and height, so a circle's
   * gradient stretched by the frame's proportions.
   */
  private fun paintGround(canvas: Canvas, sky: Sky?, w: Float, h: Float) {
    if (sky == null) {
      canvas.drawColor(Color.WHITE)
      return
    }
    val cx = (sky.glowCentre.x * w).toFloat()
    val cy = (sky.glowCentre.y * h).toFloat()
    val radius = max(1f, (sky.glowCentre.reach * w).toFloat())
    val colors = sky.glow.map(SkyColor::argb).toIntArray()
    val stops = FloatArray(colors.size) { it.toFloat() / (colors.size - 1) }
    val shader = RadialGradient(cx, cy, radius, colors, stops, Shader.TileMode.CLAMP)
    shader.setLocalMatrix(Matrix().apply { setScale(1f, h / w, cx, cy) })
    canvas.drawRect(0f, 0f, w, h, Paint().apply { this.shader = shader })
  }

  /**
   * The stars, in a layer of their own with the clouds' shapes cut out of it at
   * each image's own alpha rather than the cloud's opacity: a star behind a
   * cloud's body is gone, one under its soft edge dimmed, which the cloud
   * itself, all but clear at night, could not do. Stars where the text sits
   * are left out, where one would read as a stray mark on a glyph.
   */
  private fun paintStars(
    context: Context,
    canvas: Canvas,
    sky: Sky,
    w: Float,
    h: Float,
    scale: Float,
    widthDp: Float,
    heightDp: Float,
    textArea: FrameArea,
    starArea: Double = STAR_AREA,
  ) {
    val shown =
      SkyStar.all.take(SkyStar.count(widthDp.toDouble(), heightDp.toDouble(), starArea)).filterNot {
        textArea.contains(it.left / 100, it.top / 100)
      }
    if (shown.isEmpty()) return
    val layer = canvas.saveLayer(0f, 0f, w, h, null)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    for (star in shown) {
      val x = (star.left / 100 * w).toFloat()
      val y = (star.top / 100 * h).toFloat()
      val size = (star.size * scale).toFloat()
      val alpha = (star.brightness * sky.stars).toFloat().coerceIn(0f, 1f)
      val tint = star.tint.argb
      if (star.sparkle) {
        // Its rays over a faint glow.
        paint.shader = RadialGradient(x, y, size / 2, withAlpha(tint, 0.4f * alpha), withAlpha(tint, 0f), Shader.TileMode.CLAMP)
        canvas.drawCircle(x, y, size / 2, paint)
        paint.shader = null
        paint.color = withAlpha(tint, alpha)
        canvas.drawPath(sparkle(x, y, size), paint)
      } else {
        // A point of light with a soft halo.
        paint.shader = RadialGradient(x, y, size, withAlpha(tint, 0.6f * alpha), withAlpha(tint, 0f), Shader.TileMode.CLAMP)
        canvas.drawCircle(x, y, size, paint)
        paint.shader = null
        paint.color = withAlpha(tint, alpha)
        canvas.drawCircle(x, y, size / 2, paint)
      }
    }
    val cut = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OUT) }
    for (cloud in SkyCloud.all) drawCloud(context, canvas, cloud, w, h, cut)
    canvas.restoreToCount(layer)
  }

  /** Each cloud's shape in white, at its own opacity, raised for the widget and dimmed by how dark the sky is. */
  private fun paintClouds(context: Context, canvas: Canvas, sky: Sky, w: Float, h: Float) {
    if (sky.clouds <= 0) return
    for (cloud in SkyCloud.all) {
      val opacity = (min(cloud.opacity * CLOUD_GAIN, 1.0) * sky.clouds).toFloat()
      val paint =
        Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
          // The site's image is the mask, so the edge is the art's, but the
          // body is white rather than the image's pale blue, which the midday
          // sky would swallow at a widget's size.
          colorFilter = PorterDuffColorFilter(Color.WHITE, PorterDuff.Mode.SRC_IN)
          alpha = (opacity * 255).roundToInt().coerceIn(0, 255)
        }
      drawCloud(context, canvas, cloud, w, h, paint)
    }
  }

  private fun drawCloud(context: Context, canvas: Canvas, cloud: SkyCloud, w: Float, h: Float, paint: Paint) {
    val width = (cloud.width / 100 * w).toFloat()
    // Decoded at the size it's drawn: the site's full-size clouds are many
    // times too large for a widget.
    val image = image(context, cloud.image, ceil(width).toInt()) ?: return
    val left = (cloud.start / 100 * w).toFloat()
    val top = (cloud.top / 100 * h).toFloat()
    val height = width * image.height / image.width
    canvas.drawBitmap(image, null, RectF(left, top, left + width, top + height), paint)
  }

  /** The site's four-pointed sparkle (`SPARKLE_PATH`), its sides drawn in toward the centre so it is all rays. */
  private fun sparkle(cx: Float, cy: Float, size: Float): Path {
    val r = size / 2
    val pinch = 0.07f * r
    return Path().apply {
      moveTo(cx, cy - r)
      cubicTo(cx + pinch, cy - pinch, cx + pinch, cy - pinch, cx + r, cy)
      cubicTo(cx + pinch, cy + pinch, cx + pinch, cy + pinch, cx, cy + r)
      cubicTo(cx - pinch, cy + pinch, cx - pinch, cy + pinch, cx - r, cy)
      cubicTo(cx - pinch, cy - pinch, cx - pinch, cy - pinch, cx, cy - r)
      close()
    }
  }

  private fun withAlpha(color: Int, alpha: Float): Int =
    (color and 0x00FFFFFF) or ((alpha.coerceIn(0f, 1f) * 255).roundToInt() shl 24)

  private val cache = LruCache<String, Bitmap>(12)

  /**
   * One of the site's images, `name.webp` from the app's assets, at its own
   * size or scaled to `pixelWidth` across, kept for as long as the process is.
   */
  @Synchronized
  private fun image(context: Context, name: String, pixelWidth: Int?): Bitmap? {
    val key = "$name@${pixelWidth ?: 0}"
    cache.get(key)?.let { return it }
    val decoded =
      try {
        context.assets.open("$name.webp").use { stream ->
          if (pixelWidth == null) {
            BitmapFactory.decodeStream(stream)
          } else {
            // Decoded at the nearest power of two above the size it's drawn,
            // rather than in full first, then scaled the rest of the way.
            val bytes = stream.readBytes()
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= max(pixelWidth, 1)) sample *= 2
            val sampled =
              BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: return null
            val targetWidth = max(pixelWidth, 1)
            val targetHeight = max(1, sampled.height * targetWidth / sampled.width)
            Bitmap.createScaledBitmap(sampled, targetWidth, targetHeight, true)
          }
        }
      } catch (_: java.io.IOException) {
        null
      } ?: return null
    cache.put(key, decoded)
    return decoded
  }
}
