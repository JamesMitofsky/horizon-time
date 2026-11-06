package com.ordinaryshapes.horizontime

import android.content.Context
import com.ordinaryshapes.horizontime.core.HorizonDirection
import com.ordinaryshapes.horizontime.core.HorizonCrossing
import com.ordinaryshapes.horizontime.core.HorizonTime
import com.ordinaryshapes.horizontime.core.Sky
import com.ordinaryshapes.horizontime.core.SkyPoint
import com.ordinaryshapes.horizontime.core.SkyScheme
import com.ordinaryshapes.horizontime.core.SunPhase

// The face's layout and colours, shared by the app's screen, the
// complications and, by hand, the face's XML (face/src/main/res/raw/
// watchface.xml): keep the three in step. The colours are the Apple Watch
// face's (apps/watch/Shared/Style.swift).

/** Where the text sits, as fractions of the face: the sky reads its scheme from behind it, and leaves its stars out of it. */
object TextArea {
  const val LEFT = 0.08
  const val TOP = 0.26
  const val RIGHT = 0.92
  const val BOTTOM = 0.76

  val focus = SkyPoint(0.5, (TOP + BOTTOM) / 2)

  fun contains(x: Double, y: Double) = x in LEFT..RIGHT && y in TOP..BOTTOM
}

/** The ink over a sky: near-black under a sky pale enough for dark text, near-white after. */
object Ink {
  private const val DARK = 0xff121212.toInt()
  private const val LIGHT = 0xfffafafa.toInt()

  /** The reading's ink over [sky], read at [TextArea.focus]. */
  fun of(sky: Sky): Int = if (sky.scheme == SkyScheme.LIGHT) DARK else LIGHT

  /** The label's and the flipside's: the ink thinned, as the site thins it. */
  fun thinned(ink: Int, scheme: SkyScheme): Int {
    val alpha = if (scheme == SkyScheme.LIGHT) 0.55 else 0.62
    return ((alpha * 255).toInt() shl 24) or (ink and 0xffffff)
  }

  /** With no place, or in ambient mode: on black. */
  const val ON_BLACK = 0xffd9d9d9.toInt()
}

/**
 * The ring's colour: black from sunrise to sunset, white from sunset to
 * sunrise, its own and not the ink, which turns in mid-twilight.
 */
object Ring {
  private const val DAY = 0xd90d0d0d.toInt()
  private const val NIGHT = 0xe6ffffff.toInt()

  fun of(phase: SunPhase): Int = if (phase.isDaytime) DAY else NIGHT

  /** As a fraction of the face's width: 3%, as on the Apple Watch. */
  const val WIDTH = 0.03
}

/** E.g. `4 hours, 30 minutes past sunrise`, for a screen reader, which would otherwise read the label as one unfamiliar word. */
fun HorizonTime.spoken(context: Context): String {
  val hours = seconds / 3600
  val minutes = seconds / 60 % 60
  val duration =
    listOfNotNull(
        if (hours > 0) context.resources.getQuantityString(R.plurals.hours, hours.toInt(), hours)
        else null,
        context.resources.getQuantityString(R.plurals.minutes, minutes.toInt(), minutes),
      )
      .joinToString(", ")
  val format =
    when (direction) {
      HorizonDirection.ELAPSED ->
        if (crossingKind == HorizonCrossing.SUNRISE) R.string.past_sunrise else R.string.past_sunset
      HorizonDirection.COUNTDOWN ->
        if (crossingKind == HorizonCrossing.SUNRISE) R.string.until_sunrise
        else R.string.until_sunset
    }
  return context.getString(format, duration)
}
