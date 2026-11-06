package com.ordinaryshapes.horizontime.core

import kotlin.math.abs
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable
import org.junit.jupiter.api.Test

/**
 * Holds the Kotlin sky to the site's own answers in fixtures/sky.json,
 * generated from apps/web/src/lib/sky.ts.
 *
 * Numbers are compared within the Swift port's tolerance and each colour
 * channel within one step of 255, where a value on the edge of a step could
 * round either way: V8's `hypot` and `pow` aren't fdlibm's, and the fixtures
 * may be written on a machine whose V8 differs by an ulp. The stars and
 * clouds are fixed, so they must match exactly.
 */
class SkyFixtureTest {
  @Serializable private class Place(val name: String, val latitude: Double, val longitude: Double)

  @Serializable private class Point(val x: Double, val y: Double)

  @Serializable private class Sun(val altitude: Double, val azimuth: Double)

  @Serializable private class Centre(val x: Double, val y: Double, val reach: Double)

  @Serializable
  private class SkyValue(
    val scheme: String,
    val color: String,
    val glow: List<String>,
    val glowCentre: Centre,
    val clouds: Double,
    val stars: Double,
  )

  @Serializable
  private class SkyCase(
    val place: String,
    val at: Double,
    val focus: Point,
    val sun: Sun,
    val sky: SkyValue,
  )

  @Serializable
  private class Star(
    val left: Double,
    val top: Double,
    val size: Double,
    val sparkle: Boolean,
    val brightness: Double,
    val tint: String,
    val twinkle: Double,
    val phase: Double,
  )

  @Serializable
  private class Cloud(
    val image: String,
    val top: Double,
    val width: Double,
    val head: Double,
    val opacity: Double,
    val duration: Double,
    val start: Double,
  )

  @Serializable
  private class File(
    val glowStops: Int,
    val driftFrom: Double,
    val driftTo: Double,
    val places: List<Place>,
    val skies: List<SkyCase>,
    val stars: List<Star>,
    val clouds: List<Cloud>,
  )

  private val fixtures = Fixtures.read<File>("sky.json")

  private fun coordinates(name: String): HorizonCoordinates {
    val place = fixtures.places.first { it.name == name }
    return HorizonCoordinates(place.latitude, place.longitude)
  }

  private fun close(a: Double, b: Double) = abs(a - b) <= TOLERANCE

  /** Within one step of 255 in every channel. */
  private fun close(a: SkyColor, hex: String): Boolean {
    val b = SkyColor.fromHex(hex)
    return abs(a.red - b.red) <= 1 && abs(a.green - b.green) <= 1 && abs(a.blue - b.blue) <= 1
  }

  @Test
  fun constantsMatch() {
    assertEquals(fixtures.glowStops, Sky.GLOW_STOPS)
    assertEquals(fixtures.driftFrom, SkyCloud.DRIFT_FROM)
    assertEquals(fixtures.driftTo, SkyCloud.DRIFT_TO)
  }

  @Test
  fun sunPositionsMatchSuncalc() {
    val mismatches = Mismatches()
    for (c in fixtures.skies) {
      val place = coordinates(c.place)
      val sun = SunCalc.position(c.at, place.latitude, place.longitude)
      // Azimuth wraps at north, where 0 and 359.99… are neighbours.
      val azimuthGap = abs(sun.azimuth - c.sun.azimuth)
      mismatches.check(
        close(sun.altitude, c.sun.altitude) && minOf(azimuthGap, 360 - azimuthGap) <= TOLERANCE
      ) {
        "${c.place} at ${c.at.toLong()}: got $sun, want ${c.sun.altitude}, ${c.sun.azimuth}"
      }
    }
    mismatches.report("sun positions", fixtures.skies.size)
  }

  @Test
  fun skiesMatch() {
    val mismatches = Mismatches()
    for (c in fixtures.skies) {
      val sky = Sky.at(c.at.toLong(), coordinates(c.place), SkyPoint(c.focus.x, c.focus.y))
      val want = c.sky
      val ok =
        sky.scheme.name.lowercase() == want.scheme &&
          close(sky.color, want.color) &&
          sky.glow.size == want.glow.size &&
          sky.glow.zip(want.glow).all { (a, b) -> close(a, b) } &&
          close(sky.glowCentre.x, want.glowCentre.x) &&
          close(sky.glowCentre.y, want.glowCentre.y) &&
          close(sky.glowCentre.reach, want.glowCentre.reach) &&
          close(sky.clouds, want.clouds) &&
          close(sky.stars, want.stars)
      mismatches.check(ok) {
        "${c.place} at ${c.at.toLong()}: got ${sky.scheme} ${sky.color.hex} " +
          "${sky.glow.map { it.hex }} ${sky.glowCentre} clouds ${sky.clouds} stars ${sky.stars}, " +
          "want ${want.scheme} ${want.color} ${want.glow}"
      }
    }
    mismatches.report("skies", fixtures.skies.size)
  }

  @Test
  fun starsMatch() {
    assertEquals(fixtures.stars.size, SkyStar.all.size)
    val mismatches = Mismatches()
    for ((index, pair) in SkyStar.all.zip(fixtures.stars).withIndex()) {
      val (star, want) = pair
      mismatches.check(
        star.left == want.left &&
          star.top == want.top &&
          star.size == want.size &&
          star.sparkle == want.sparkle &&
          star.brightness == want.brightness &&
          star.tint.hex == want.tint &&
          star.twinkle == want.twinkle &&
          star.phase == want.phase
      ) {
        "star $index: got $star"
      }
    }
    mismatches.report("stars", fixtures.stars.size)
  }

  @Test
  fun cloudsMatch() {
    assertEquals(fixtures.clouds.size, SkyCloud.all.size)
    for ((cloud, want) in SkyCloud.all.zip(fixtures.clouds)) {
      assertEquals(want.image, cloud.image)
      assertEquals(want.top, cloud.top)
      assertEquals(want.width, cloud.width)
      assertEquals(want.head, cloud.head)
      assertEquals(want.opacity, cloud.opacity)
      assertEquals(want.duration, cloud.duration)
      assertEquals(want.start, cloud.start, TOLERANCE)
    }
  }

  /**
   * Guards against the fixtures loading but holding nothing to compare: they
   * must reach both schemes, starlight, and a dusk's mid-tones.
   */
  @Test
  fun fixturesCoverDayNightAndTwilight() {
    val skies = fixtures.skies.map { it.sky }
    assertTrue(skies.any { it.scheme == "light" })
    assertTrue(skies.any { it.scheme == "dark" })
    assertTrue(skies.any { it.stars == 1.0 })
    assertTrue(skies.any { it.stars > 0 && it.stars < 1 })
    assertTrue(skies.any { it.glow.toSet().size > 1 })
  }

  private companion object {
    const val TOLERANCE = 1e-7
  }
}
