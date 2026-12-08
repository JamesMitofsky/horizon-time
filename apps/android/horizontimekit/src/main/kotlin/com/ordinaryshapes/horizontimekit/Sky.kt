package com.ordinaryshapes.horizontimekit

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tanh

// The sky behind a moment, ported from apps/web/src/lib/sky.ts, which is the
// specification: read it for the reasoning behind each value. This file keeps
// its structure and names, and the iOS port's (Sky.swift), so the three can be
// compared side by side, and fixtures/sky.json holds the TypeScript's own
// answers for the tests to check this against.
//
// The colour follows the sun's elevation rather than the clock: blue by day,
// warm either side of a crossing, rose and then lavender through twilight,
// deep at night. And the sky is painted as a glow round the sun's place on it,
// the sky's dome squashed to fit the frame: east on the left, west on the
// right, the zenith at the top and the horizon along the bottom. So the glow
// rises out of the bottom-left corner and sets into the bottom-right.

/** Light while the sky is pale enough for dark text, dark after. */
enum class SkyScheme(val rawValue: String) {
  LIGHT("light"),
  DARK("dark"),
}

/** A point in a frame the sky fills, as fractions of its width and height from its top-left corner. */
data class SkyPoint(val x: Double, val y: Double)

/** A colour as the site writes it, `#rrggbb`: gamma-encoded sRGB, a whole step of 255 in each channel. */
data class SkyColor(val red: Int, val green: Int, val blue: Int) {
  val hex: String
    get() = String.format(Locale.ROOT, "#%02x%02x%02x", red, green, blue)

  /** As an opaque Android colour int, `0xFFrrggbb`. */
  val argb: Int
    get() = (0xFF shl 24) or (red shl 16) or (green shl 8) or blue

  companion object {
    /** From `#rrggbb`. */
    fun fromHex(hex: String): SkyColor {
      val value = hex.removePrefix("#").toInt(16)
      return SkyColor(value shr 16 and 0xff, value shr 8 and 0xff, value and 0xff)
    }
  }
}

/**
 * Where a glow sits in its frame: the sun's place, with `y` past 1 for a sun
 * below the horizon, and its reach, the distance from there to the frame's
 * farthest corner, where the glow's last colour lands. All three are fractions
 * of the frame's width and height, so the glow is an ellipse stretched as the
 * frame is.
 */
data class GlowCentre(val x: Double, val y: Double, val reach: Double)

/** The sky at one moment, and the scheme text reads in under it. */
data class Sky(
  /** Read from the sky's colour behind the focus it was asked for. */
  val scheme: SkyScheme,
  /** The sky's colour behind that focus. */
  val color: SkyColor,
  /** The sky across the whole frame: `GLOW_STOPS` colours, from the sun's place out to the farthest corner, evenly spaced. */
  val glow: List<SkyColor>,
  val glowCentre: GlowCentre,
  /** How much of each cloud's own opacity shows, 0–1. */
  val clouds: Double,
  /** How much of each star's own brightness shows, 0–1. */
  val stars: Double,
) {
  companion object {
    /** How many colours the glow is sampled at. */
    const val GLOW_STOPS = 17

    /** Where the site's content sits, and the default focus. */
    val FOCUS = SkyPoint(0.5, 0.5)

    /** The sky over `coordinates` at `moment`, its scheme read from the colour behind `focus`. */
    fun at(moment: Instant, coordinates: HorizonCoordinates, focus: SkyPoint = FOCUS): Sky {
      val sun = SunCalc.position(epochMs(moment), coordinates.latitude, coordinates.longitude)
      val altitude = sun.altitude
      val azimuth = sun.azimuth

      // The sun's place in the frame, east on the left, its easting flattened
      // by its height.
      val x = (1 - sin(azimuth * RAD) * cos(altitude * RAD)) / 2
      val y = 1 - altitude / 90
      val reach = hypot(max(x, 1 - x), max(y, 1 - y))

      // The elevation the sky is painted as a given distance out from the sun,
      // 0 at its place and 1 at the frame's farthest corner.
      fun turn(distance: Double): Double = tanh(GLOW_SHARPNESS * cos(PI * distance)) / tanh(GLOW_SHARPNESS)
      fun seen(distance: Double): Double = altitude + GLOW_SPREAD * turn(distance)

      val tint = tintAt(seen(hypot(focus.x - x, focus.y - y) / reach))
      val rgb = linearSrgb(tint.color)
      return Sky(
        scheme = if (luminance(rgb) >= SCHEME_TURN) SkyScheme.LIGHT else SkyScheme.DARK,
        color = skyColor(rgb),
        glow = (0 until GLOW_STOPS).map {
          skyColor(linearSrgb(tintAt(seen(it.toDouble() / (GLOW_STOPS - 1))).color))
        },
        glowCentre = GlowCentre(x, y, reach),
        clouds = tint.clouds,
        stars = tint.stars,
      )
    }

    // Keyframes

    /** A colour as OKLCH: lightness 0–1, chroma, hue in degrees. */
    private class Oklch(val l: Double, val c: Double, val h: Double)

    private class Lab(val l: Double, val a: Double, val b: Double)

    private class Rgb(val r: Double, val g: Double, val b: Double)

    private class Keyframe(
      /** The sun's elevation, in degrees above the horizon. */
      val elevation: Double,
      val color: Oklch,
      val clouds: Double,
      val stars: Double,
    )

    private class Tint(val color: Lab, val clouds: Double, val stars: Double)

    /** Ordered by elevation; blended in OKLab between, held beyond either end. */
    private val keyframes =
      listOf(
        Keyframe(-18.0, Oklch(0.11, 0.03, 265.0), 0.12, 1.0),
        Keyframe(-12.0, Oklch(0.16, 0.04, 282.0), 0.18, 0.7),
        Keyframe(-7.0, Oklch(0.32, 0.055, 305.0), 0.3, 0.15),
        Keyframe(-4.0, Oklch(0.57, 0.07, 10.0), 0.55, 0.0),
        Keyframe(-1.0, Oklch(0.86, 0.055, 40.0), 0.85, 0.0),
        Keyframe(4.0, Oklch(0.93, 0.045, 75.0), 0.95, 0.0),
        Keyframe(12.0, Oklch(0.915, 0.045, 228.0), 1.0, 0.0),
      )

    /**
     * The relative luminance at which black text and white text read at the
     * same contrast: paler than this, dark text reads better.
     */
    private val SCHEME_TURN = sqrt(0.05 * 1.05) - 0.05

    private const val RAD = PI / 180

    /** How far, in degrees of elevation, the glow moves the sun. */
    private const val GLOW_SPREAD = 4.0

    /** How sharply the glow turns from the sun's colour to the far corner's. */
    private const val GLOW_SHARPNESS = 1.5

    /** The colour, in OKLab, cloud cover and starlight the sky has at a solar elevation. */
    private fun tintAt(elevation: Double): Tint {
      val upper = keyframes.indexOfFirst { it.elevation > elevation }
      val (from, to) =
        when (upper) {
          -1 -> keyframes.last() to keyframes.last()
          0 -> keyframes[0] to keyframes[0]
          else -> keyframes[upper - 1] to keyframes[upper]
        }
      val t =
        if (from.elevation == to.elevation) 0.0
        else (elevation - from.elevation) / (to.elevation - from.elevation)
      val a = oklab(from.color)
      val b = oklab(to.color)
      return Tint(
        Lab(lerp(a.l, b.l, t), lerp(a.a, b.a, t), lerp(a.b, b.b, t)),
        lerp(from.clouds, to.clouds, t),
        lerp(from.stars, to.stars, t),
      )
    }

    private fun lerp(a: Double, b: Double, t: Double): Double = a + (b - a) * t

    private fun oklab(color: Oklch): Lab =
      Lab(color.l, color.c * cos(color.h * RAD), color.c * sin(color.h * RAD))

    /** OKLab to linear sRGB, by Björn Ottosson's published matrices, each channel clipped to sRGB. */
    private fun linearSrgb(lab: Lab): Rgb {
      val l = lab.l
      val a = lab.a
      val b = lab.b
      // `pow` rather than multiplying out, as the JavaScript's `**` is.
      val l_ = (l + 0.3963377774 * a + 0.2158037573 * b).pow(3)
      val m_ = (l - 0.1055613458 * a - 0.0638541728 * b).pow(3)
      val s_ = (l - 0.0894841775 * a - 1.291485548 * b).pow(3)
      fun clip(v: Double): Double = min(max(v, 0.0), 1.0)
      // Each sum in three terms, left to right as the JavaScript's are.
      val r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_
      val g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_
      val bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
      return Rgb(clip(r), clip(g), clip(bl))
    }

    /** WCAG relative luminance of a linear sRGB colour. */
    private fun luminance(rgb: Rgb): Double = 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b

    /** Linear sRGB to the site's `#rrggbb`. */
    private fun skyColor(rgb: Rgb): SkyColor {
      fun channel(c: Double): Int {
        val srgb = if (c <= 0.0031308) 12.92 * c else 1.055 * c.pow(1 / 2.4) - 0.055
        return SunCalc.jsRound(srgb * 255).toInt()
      }
      return SkyColor(channel(rgb.r), channel(rgb.g), channel(rgb.b))
    }
  }
}

// Stars

/** One star, fixed in the sky. */
data class SkyStar(
  /** Where its centre sits, as percentages of the frame's width and height. */
  val left: Double,
  val top: Double,
  /** Its whole extent, in points: a dot's diameter, or a sparkle's span from tip to tip. */
  val size: Double,
  /** A sparkle, with four rays, rather than a dot. Only the brightest are. */
  val sparkle: Boolean,
  /** Its opacity at full night, at the peak of its twinkle; `Sky.stars` scales it. */
  val brightness: Double,
  /** From blue-white to pale gold. */
  val tint: SkyColor,
  /** Seconds one twinkle takes. */
  val twinkle: Double,
  /** How far into its twinkle the star is when the sky appears, 0–1. */
  val phase: Double,
) {
  companion object {
    /** Points of sky to each star on the site: a frame shows as many as fit its area at this density. */
    const val AREA = 22_000.0

    /**
     * Every star there is, the first ones spread evenly over the sky however
     * many are taken: placed along a Halton sequence, and everything else
     * drawn from a seeded generator, so every sky shows the same stars.
     */
    val all: List<SkyStar> by lazy {
      val random = Mulberry32(0x5ca77eu)
      val tints = listOf("#fffaf0", "#eef3ff", "#fff1dc").map(SkyColor::fromHex)
      (0 until 100).map { i ->
        val x = halton(i + 1, 2)
        val y = halton(i + 1, 3)
        val magnitude = random.next().pow(3)
        val sparkle = magnitude > 0.42
        // Dimmer toward the horizon, where a star is seen through more air.
        val horizon = 1 - 0.55 * y.pow(2)
        val tint = random.next()
        SkyStar(
          left = round2(x * 100),
          top = round2(y * 100),
          size = round2(if (sparkle) 8 + 10 * magnitude else 1.5 + 2.5 * magnitude),
          sparkle = sparkle,
          brightness = round2((0.5 + 0.5 * magnitude) * horizon),
          tint = tints[if (tint < 0.6) 0 else if (tint < 0.85) 1 else 2],
          twinkle = round2(3 + 4 * random.next()),
          phase = round2(random.next()),
        )
      }
    }

    /** How many of `all` a frame `width` by `height` shows, at `area` points of sky to each star. */
    fun count(width: Double, height: Double, area: Double = AREA): Int =
      min(all.size, SunCalc.jsRound(width * height / area).toInt())

    /** The `index`th term of the Halton sequence in `base`, in [0, 1). */
    private fun halton(index: Int, base: Int): Double {
      var result = 0.0
      var f = 1.0 / base
      var i = index
      while (i > 0) {
        result += f * (i % base)
        f /= base
        i /= base
      }
      return result
    }

    /**
     * `+value.toFixed(2)`, for a value that isn't negative: the nearest
     * hundredth to the double's exact value, a tie going up. Ties are common
     * here, since a base-2 Halton coordinate is a sum of halves: 0.03125 is
     * 3.125%. `BigDecimal(Double)` holds the double's exact binary value, so
     * rounding it half up decides the tie from the exact decimal expansion, as
     * JavaScript does.
     */
    private fun round2(value: Double): Double {
      require(value >= 0)
      return BigDecimal(value).setScale(2, RoundingMode.HALF_UP).toDouble()
    }
  }
}

/**
 * The site's small seeded generator of numbers in [0, 1). JavaScript's `| 0`,
 * `>>>` and `Math.imul` are all 32-bit two's complement, which Kotlin's
 * unsigned 32-bit arithmetic, wrapping on overflow, reproduces bit for bit.
 */
private class Mulberry32(private var seed: UInt) {
  fun next(): Double {
    seed += 0x6d2b79f5u
    var t = (seed xor (seed shr 15)) * (1u or seed)
    t = (t + ((t xor (t shr 7)) * (61u or t))) xor t
    return (t xor (t shr 14)).toDouble() / 4_294_967_296.0
  }
}

// Clouds

/**
 * One cloud. On the site each drifts left to right across the sky forever; a
 * still frame shows it where its drift has it when the sky appears.
 */
data class SkyCloud(
  /** The site's image, `apps/web/src/assets/sky/<image>.webp`. */
  val image: String,
  /** Distance from the top, as a percentage of the frame's height. */
  val top: Double,
  /** Width, as a percentage of the frame's width. */
  val width: Double,
  /** Seconds into its drift the cloud already is when the sky appears. */
  val head: Double,
  /** Its opacity in full daylight; `Sky.clouds` scales it. */
  val opacity: Double,
) {
  /** Seconds one crossing takes: larger clouds read as nearer, so drift faster. */
  val duration: Double = SunCalc.jsRound(DRIFT_SCALE / width)

  /**
   * Where the cloud's left edge sits when the sky appears, as a percentage of
   * the frame's width: the frame a still image of the sky shows.
   */
  val start: Double
    get() = DRIFT_FROM + (DRIFT_TO - DRIFT_FROM) * ((head % duration) / duration)

  companion object {
    /**
     * Where a cloud's drift starts and ends, as a percentage of the frame's
     * width: wholly off its left edge, then wholly off its right.
     */
    const val DRIFT_FROM = -45.0
    const val DRIFT_TO = 145.0

    private const val DRIFT_SCALE = 10_800.0

    val all: List<SkyCloud> =
      listOf(
        SkyCloud("cloud-1", top = 8.0, width = 12.0, head = 284.0, opacity = 0.5),
        SkyCloud("cloud-3", top = 34.0, width = 28.0, head = 65.0, opacity = 0.5),
        SkyCloud("cloud-1", top = 55.0, width = 9.0, head = 790.0, opacity = 0.35),
        SkyCloud("cloud-3", top = 74.0, width = 15.0, head = 398.0, opacity = 0.45),
      )
  }
}
