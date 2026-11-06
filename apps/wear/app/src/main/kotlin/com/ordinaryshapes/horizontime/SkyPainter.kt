package com.ordinaryshapes.horizontime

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
import com.ordinaryshapes.horizontime.core.Sky
import com.ordinaryshapes.horizontime.core.SkyCloud
import com.ordinaryshapes.horizontime.core.SkyStar

/**
 * The site's sky (apps/web/src/lib/sky.ts, ported as core's [Sky]), painted
 * as the iOS widget and the Apple Watch paint it
 * (apps/ios/HorizonTimeWidget/SkyBackground.swift): a glow round the sun's
 * place, the sky's dome squashed to fit the frame, under the paper's grain;
 * by night the stars, each cloud covering the ones behind it; and the
 * clouds, dimmed with the light. It holds still, so it's the frame a still
 * image of the site's sky shows: each cloud where its drift has it when the
 * sky appears, each star at the peak of its twinkle.
 *
 * The images are the site's own (apps/web/src/assets/sky), compiled into the
 * app as drawables by the build, so the two never drift apart.
 */
class SkyPainter(context: Context) {
  private val resources = context.applicationContext.resources

  /**
   * Paints [sky] over the whole of [canvas], [width] by [height] pixels, with
   * [point] pixels to each of the site's points, which sizes the stars and
   * the paper's grain.
   */
  fun paint(canvas: Canvas, width: Float, height: Float, point: Float, sky: Sky) {
    paintGlow(canvas, width, height, sky)
    paintPaper(canvas, width, height, point)
    if (sky.stars > 0) {
      // The stars in a layer of their own, with the clouds' shapes cut out
      // of it at each image's own alpha: a star behind a cloud's body is
      // gone, one under its soft edge dimmed, which the cloud itself, all but
      // clear at night, couldn't do.
      val layer = canvas.saveLayer(0f, 0f, width, height, null)
      paintStars(canvas, width, height, point, sky)
      val cut = Paint(Paint.FILTER_BITMAP_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OUT) }
      for (cloud in SkyCloud.all) paintCloud(canvas, width, height, cloud, cut)
      canvas.restoreToCount(layer)
    }
    val white =
      Paint(Paint.FILTER_BITMAP_FLAG).apply {
        colorFilter = PorterDuffColorFilter(Color.WHITE, PorterDuff.Mode.SRC_IN)
      }
    for (cloud in SkyCloud.all) {
      white.alpha = (minOf(cloud.opacity * CLOUD_GAIN, 1.0) * sky.clouds * 255).toInt()
      paintCloud(canvas, width, height, cloud, white)
    }
  }

  /**
   * The glow, an ellipse filling the frame as the site's `ellipse R R`
   * does: its radii are fractions of the frame's width and height.
   */
  private fun paintGlow(canvas: Canvas, width: Float, height: Float, sky: Sky) {
    val centre = sky.glowCentre
    val gradient =
      RadialGradient(
        0f,
        0f,
        1f,
        sky.glow.map { it.argb }.toIntArray(),
        FloatArray(sky.glow.size) { it / (sky.glow.size - 1f) },
        Shader.TileMode.CLAMP,
      )
    gradient.setLocalMatrix(
      Matrix().apply {
        setScale((centre.reach * width).toFloat(), (centre.reach * height).toFloat())
        postTranslate((centre.x * width).toFloat(), (centre.y * height).toFloat())
      }
    )
    canvas.drawRect(0f, 0f, width, height, Paint().apply { shader = gradient })
  }

  /** The site's paper grain, tiled a pixel of the image to each point. */
  private fun paintPaper(canvas: Canvas, width: Float, height: Float, point: Float) {
    val shader = BitmapShader(image(R.drawable.paper_noise), Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
    shader.setLocalMatrix(Matrix().apply { setScale(point, point) })
    canvas.drawRect(0f, 0f, width, height, Paint(Paint.FILTER_BITMAP_FLAG).apply { this.shader = shader })
  }

  /**
   * As many of the site's stars as fit the frame at the watch's density,
   * less any behind the text, where one would read as a stray mark on a
   * glyph rather than a star behind it.
   */
  private fun paintStars(canvas: Canvas, width: Float, height: Float, point: Float, sky: Sky) {
    val shown =
      SkyStar.all
        .take(SkyStar.count((width / point).toDouble(), (height / point).toDouble(), STAR_AREA))
        .filter { !TextArea.contains(it.left / 100, it.top / 100) }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    for (star in shown) {
      val x = (star.left / 100 * width).toFloat()
      val y = (star.top / 100 * height).toFloat()
      val size = (star.size * point).toFloat()
      val opacity = star.brightness * sky.stars
      val tint = star.tint.argb
      if (star.sparkle) {
        // Its rays over a faint glow.
        paint.shader = halo(x, y, size / 2, tint, 0.4 * opacity)
        canvas.drawCircle(x, y, size / 2, paint)
        paint.shader = null
        paint.color = withAlpha(tint, opacity)
        canvas.drawPath(sparkle(x, y, size), paint)
      } else {
        // A point of light with a soft halo.
        paint.shader = halo(x, y, size, tint, 0.6 * opacity)
        canvas.drawCircle(x, y, size, paint)
        paint.shader = null
        paint.color = withAlpha(tint, opacity)
        canvas.drawCircle(x, y, size / 2, paint)
      }
    }
  }

  private fun halo(x: Float, y: Float, radius: Float, tint: Int, alpha: Double) =
    RadialGradient(x, y, radius, withAlpha(tint, alpha), withAlpha(tint, 0.0), Shader.TileMode.CLAMP)

  /** The site's four-pointed sparkle (`SPARKLE_PATH`), its sides drawn in toward the centre so it's all rays. */
  private fun sparkle(x: Float, y: Float, size: Float): Path {
    val r = size / 2
    val pinch = 0.07f * r
    return Path().apply {
      moveTo(x, y - r)
      cubicTo(x + pinch, y - pinch, x + pinch, y - pinch, x + r, y)
      cubicTo(x + pinch, y + pinch, x + pinch, y + pinch, x, y + r)
      cubicTo(x - pinch, y + pinch, x - pinch, y + pinch, x - r, y)
      cubicTo(x - pinch, y - pinch, x - pinch, y - pinch, x, y - r)
      close()
    }
  }

  /** A cloud's image where its drift has it when the sky appears, in [paint]. */
  private fun paintCloud(canvas: Canvas, width: Float, height: Float, cloud: SkyCloud, paint: Paint) {
    val bitmap = image(if (cloud.image == "cloud-1") R.drawable.cloud_1 else R.drawable.cloud_3)
    val left = (cloud.start / 100 * width).toFloat()
    val top = (cloud.top / 100 * height).toFloat()
    val drawnWidth = (cloud.width / 100 * width).toFloat()
    val drawnHeight = drawnWidth * bitmap.height / bitmap.width
    canvas.drawBitmap(bitmap, null, RectF(left, top, left + drawnWidth, top + drawnHeight), paint)
  }

  private fun image(id: Int): Bitmap =
    synchronized(images) {
      images.getOrPut(id) {
        BitmapFactory.decodeResource(resources, id, BitmapFactory.Options().apply { inScaled = false })
      }
    }

  companion object {
    /**
     * The site's points across a watch's screen, which the stars and the
     * paper's grain are sized in: a 450-pixel screen at twice a phone's
     * density. Every frame of the sky takes this many, whatever its pixels.
     */
    const val POINTS_ACROSS = 225f

    /**
     * Points of sky to each star: a watch shows the whole sky, as a phone's
     * screen does on the site, so it holds about as many stars as the site
     * shows on a phone, as the Apple Watch's does.
     */
    const val STAR_AREA = 2_400.0

    /**
     * How much more of each cloud's opacity the watch shows than the site,
     * whose clouds are a wash over a whole screen that reads as nothing at a
     * watch's size; the Apple Watch's gain, for the same reason.
     */
    const val CLOUD_GAIN = 1.8

    /** Decoded once for the process: the complication paints every few minutes. */
    private val images = mutableMapOf<Int, Bitmap>()

    private fun withAlpha(color: Int, alpha: Double): Int =
      ((alpha.coerceIn(0.0, 1.0) * 255).toInt() shl 24) or (color and 0xffffff)
  }
}
