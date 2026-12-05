package com.ordinaryshapes.horizontimekit

import kotlin.math.abs
import kotlin.math.min
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.json.JSONObject

/**
 * Holds the Kotlin sky to the site's own answers in fixtures/sky.json,
 * generated from apps/web/src/lib/sky.ts.
 *
 * `sin` and friends can differ by an ulp between V8 and the JVM's maths, so
 * numbers are compared within a small tolerance and each colour channel within
 * one step of 255, where a value on the edge of a step could round either way.
 * The stars and clouds are fixed, so they must match exactly.
 */
class SkyFixtureTests {
  private val fixtures = loadFixture("sky.json")

  private val places: Map<String, HorizonCoordinates> =
    fixtures.getJSONArray("places").let { array ->
      (0 until array.length()).associate { i ->
        val place = array.getJSONObject(i)
        place.getString("name") to
          HorizonCoordinates(place.getDouble("latitude"), place.getDouble("longitude"))
      }
    }

  private fun objects(key: String): List<JSONObject> =
    fixtures.getJSONArray(key).let { array -> (0 until array.length()).map(array::getJSONObject) }

  private fun close(a: Double, b: Double): Boolean = abs(a - b) <= TOLERANCE

  /** Within one step of 255 in every channel. */
  private fun close(a: SkyColor, hex: String): Boolean {
    val b = SkyColor.fromHex(hex)
    return abs(a.red - b.red) <= 1 && abs(a.green - b.green) <= 1 && abs(a.blue - b.blue) <= 1
  }

  @Test
  fun constantsMatch() {
    assertEquals(fixtures.getInt("glowStops"), Sky.GLOW_STOPS)
    assertEquals(fixtures.getDouble("driftFrom"), SkyCloud.DRIFT_FROM)
    assertEquals(fixtures.getDouble("driftTo"), SkyCloud.DRIFT_TO)
  }

  @Test
  fun sunPositionsMatchSuncalc() {
    val mismatches = Mismatches()
    val cases = objects("skies")
    for (c in cases) {
      val place = places.getValue(c.getString("place"))
      val sun = SunCalc.position(c.getDouble("at"), place.latitude, place.longitude)
      val want = c.getJSONObject("sun")
      // Azimuth wraps at north, where 0 and 359.99… are neighbours.
      val azimuthGap = abs(sun.azimuth - want.getDouble("azimuth"))
      mismatches.check(
        close(sun.altitude, want.getDouble("altitude")) && min(azimuthGap, 360 - azimuthGap) <= TOLERANCE
      ) { "${c.getString("place")} at ${c.getDouble("at")}: got $sun, want $want" }
    }
    mismatches.report("sun positions", cases.size)
  }

  @Test
  fun skiesMatch() {
    val mismatches = Mismatches()
    val cases = objects("skies")
    for (c in cases) {
      val focus = c.getJSONObject("focus")
      val sky =
        Sky.at(
          instant(c.getDouble("at")),
          places.getValue(c.getString("place")),
          SkyPoint(focus.getDouble("x"), focus.getDouble("y")),
        )
      val want = c.getJSONObject("sky")
      val glow = want.getJSONArray("glow").let { array -> (0 until array.length()).map(array::getString) }
      val centre = want.getJSONObject("glowCentre")
      val ok =
        sky.scheme.rawValue == want.getString("scheme") &&
          close(sky.color, want.getString("color")) &&
          sky.glow.size == glow.size &&
          sky.glow.zip(glow).all { (a, b) -> close(a, b) } &&
          close(sky.glowCentre.x, centre.getDouble("x")) &&
          close(sky.glowCentre.y, centre.getDouble("y")) &&
          close(sky.glowCentre.reach, centre.getDouble("reach")) &&
          close(sky.clouds, want.getDouble("clouds")) &&
          close(sky.stars, want.getDouble("stars"))
      mismatches.check(ok) {
        "${c.getString("place")} at ${c.getDouble("at")}: got ${sky.scheme} ${sky.color.hex} " +
          "${sky.glow.map { it.hex }} ${sky.glowCentre} clouds ${sky.clouds} stars ${sky.stars}, want $want"
      }
    }
    mismatches.report("skies", cases.size)
  }

  @Test
  fun starsMatch() {
    val stars = objects("stars")
    assertEquals(stars.size, SkyStar.all.size)
    val mismatches = Mismatches()
    for ((index, pair) in SkyStar.all.zip(stars).withIndex()) {
      val (star, want) = pair
      mismatches.check(
        star.left == want.getDouble("left") &&
          star.top == want.getDouble("top") &&
          star.size == want.getDouble("size") &&
          star.sparkle == want.getBoolean("sparkle") &&
          star.brightness == want.getDouble("brightness") &&
          star.tint.hex == want.getString("tint") &&
          star.twinkle == want.getDouble("twinkle") &&
          star.phase == want.getDouble("phase")
      ) { "star $index: got $star, want $want" }
    }
    mismatches.report("stars", stars.size)
  }

  @Test
  fun cloudsMatch() {
    val clouds = objects("clouds")
    assertEquals(clouds.size, SkyCloud.all.size)
    for ((cloud, want) in SkyCloud.all.zip(clouds)) {
      assertEquals(want.getString("image"), cloud.image)
      assertEquals(want.getDouble("top"), cloud.top)
      assertEquals(want.getDouble("width"), cloud.width)
      assertEquals(want.getDouble("head"), cloud.head)
      assertEquals(want.getDouble("opacity"), cloud.opacity)
      assertEquals(want.getDouble("duration"), cloud.duration)
      assertEquals(want.getDouble("start"), cloud.start, TOLERANCE)
    }
  }

  /**
   * Guards against the fixtures loading but holding nothing to compare: they
   * must reach both schemes, starlight, and a dusk's mid-tones.
   */
  @Test
  fun fixturesCoverDayNightAndTwilight() {
    val skies = objects("skies").map { it.getJSONObject("sky") }
    assertTrue(skies.any { it.getString("scheme") == "light" })
    assertTrue(skies.any { it.getString("scheme") == "dark" })
    assertTrue(skies.any { it.getDouble("stars") == 1.0 })
    assertTrue(skies.any { it.getDouble("stars") > 0 && it.getDouble("stars") < 1 })
    assertTrue(
      skies.any { sky ->
        val glow = sky.getJSONArray("glow")
        (0 until glow.length()).map(glow::getString).toSet().size > 1
      }
    )
  }

  private companion object {
    const val TOLERANCE = 1e-7
  }
}
