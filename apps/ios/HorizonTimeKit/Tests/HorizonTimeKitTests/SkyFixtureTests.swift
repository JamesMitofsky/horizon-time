import Foundation
import XCTest

@testable import HorizonTimeKit

/// Holds the Swift sky to the site's own answers in fixtures/sky.json,
/// generated from apps/web/src/lib/sky.ts.
///
/// `sin` and friends can differ by an ulp between V8 and the platform's libm,
/// so numbers are compared within a small tolerance and each colour channel
/// within one step of 255, where a value on the edge of a step could round
/// either way. The stars and clouds are fixed, so they must match exactly.
final class SkyFixtureTests: XCTestCase {
  private static let tolerance = 1e-7

  private struct Fixtures: Decodable {
    struct Place: Decodable {
      let name: String
      let latitude: Double
      let longitude: Double
    }
    struct Point: Decodable {
      let x: Double
      let y: Double
    }
    struct Sun: Decodable {
      let altitude: Double
      let azimuth: Double
    }
    struct Centre: Decodable {
      let x: Double
      let y: Double
      let reach: Double
    }
    struct SkyValue: Decodable {
      let scheme: String
      let color: String
      let glow: [String]
      let glowCentre: Centre
      let clouds: Double
      let stars: Double
    }
    struct SkyCase: Decodable {
      let place: String
      let at: Double
      let focus: Point
      let sun: Sun
      let sky: SkyValue
    }
    struct Star: Decodable {
      let left: Double
      let top: Double
      let size: Double
      let sparkle: Bool
      let brightness: Double
      let tint: String
      let twinkle: Double
      let phase: Double
    }
    struct Cloud: Decodable {
      let image: String
      let top: Double
      let width: Double
      let head: Double
      let opacity: Double
      let duration: Double
      let start: Double
    }

    let glowStops: Int
    let driftFrom: Double
    let driftTo: Double
    let places: [Place]
    let skies: [SkyCase]
    let stars: [Star]
    let clouds: [Cloud]
  }

  private static let fixtures: Fixtures = {
    // Found by walking up from this file, as FixtureTests finds its own.
    var directory = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    while directory.path != "/" {
      let candidate = directory.appendingPathComponent("fixtures/sky.json")
      if let data = try? Data(contentsOf: candidate) {
        return try! JSONDecoder().decode(Fixtures.self, from: data)
      }
      directory.deleteLastPathComponent()
    }
    fatalError("fixtures/sky.json not found above \(#filePath)")
  }()

  private func coordinates(_ name: String) -> HorizonCoordinates {
    let place = Self.fixtures.places.first { $0.name == name }!
    return HorizonCoordinates(latitude: place.latitude, longitude: place.longitude)
  }

  private func close(_ a: Double, _ b: Double) -> Bool {
    abs(a - b) <= Self.tolerance
  }

  /// Within one step of 255 in every channel.
  private func close(_ a: SkyColor, _ hex: String) -> Bool {
    let b = SkyColor(hex: hex)
    return abs(Int(a.red) - Int(b.red)) <= 1 && abs(Int(a.green) - Int(b.green)) <= 1
      && abs(Int(a.blue) - Int(b.blue)) <= 1
  }

  /// Collects mismatches and reports the first few, so a broken port fails
  /// with a readable list rather than hundreds of assertions.
  private struct Mismatches {
    private(set) var all: [String] = []
    mutating func check(_ ok: Bool, _ message: @autoclosure () -> String) {
      if !ok { all.append(message()) }
    }
    func report(_ what: String, of total: Int, file: StaticString = #filePath, line: UInt = #line) {
      guard !all.isEmpty else { return }
      XCTFail(
        "\(all.count) of \(total) \(what) differ from the TypeScript. First:\n"
          + all.prefix(10).joined(separator: "\n"), file: file, line: line)
    }
  }

  func testConstantsMatch() {
    XCTAssertEqual(Sky.glowStops, Self.fixtures.glowStops)
    XCTAssertEqual(SkyCloud.driftFrom, Self.fixtures.driftFrom)
    XCTAssertEqual(SkyCloud.driftTo, Self.fixtures.driftTo)
  }

  func testSunPositionsMatchSuncalc() {
    var mismatches = Mismatches()
    for c in Self.fixtures.skies {
      let place = coordinates(c.place)
      let sun = SunCalc.position(atMs: c.at, latitude: place.latitude, longitude: place.longitude)
      // Azimuth wraps at north, where 0 and 359.99… are neighbours.
      let azimuthGap = abs(sun.azimuth - c.sun.azimuth)
      mismatches.check(
        close(sun.altitude, c.sun.altitude) && min(azimuthGap, 360 - azimuthGap) <= Self.tolerance,
        "\(c.place) at \(c.at): got \(sun), want \(c.sun)")
    }
    mismatches.report("sun positions", of: Self.fixtures.skies.count)
  }

  func testSkiesMatch() {
    var mismatches = Mismatches()
    for c in Self.fixtures.skies {
      let sky = Sky.at(
        Date(timeIntervalSince1970: c.at / 1000), coordinates(c.place),
        focus: SkyPoint(x: c.focus.x, y: c.focus.y))
      let want = c.sky
      let ok =
        sky.scheme.rawValue == want.scheme && close(sky.color, want.color)
        && sky.glow.count == want.glow.count
        && zip(sky.glow, want.glow).allSatisfy { close($0, $1) }
        && close(sky.glowCentre.x, want.glowCentre.x) && close(sky.glowCentre.y, want.glowCentre.y)
        && close(sky.glowCentre.reach, want.glowCentre.reach)
        && close(sky.clouds, want.clouds) && close(sky.stars, want.stars)
      mismatches.check(
        ok,
        "\(c.place) at \(c.at): got \(sky.scheme) \(sky.color.hex) \(sky.glow.map(\.hex)) \(sky.glowCentre) clouds \(sky.clouds) stars \(sky.stars), want \(want)"
      )
    }
    mismatches.report("skies", of: Self.fixtures.skies.count)
  }

  /// The flat colour at an elevation is the one the glow paints at the sun's
  /// own place, where it paints the sky as it stands 4° higher (the glow's
  /// spread), so the fixtures' first glow colour checks it.
  func testFlatColoursMatchTheGlowAtTheSun() {
    var mismatches = Mismatches()
    for c in Self.fixtures.skies {
      let color = Sky.color(atElevation: c.sun.altitude + 4)
      mismatches.check(
        close(color, c.sky.glow[0]),
        "\(c.place) at \(c.at): got \(color.hex), want \(c.sky.glow[0])")
    }
    mismatches.report("flat colours", of: Self.fixtures.skies.count)
  }

  /// Below the first keyframe and above the last, the colour holds.
  func testFlatColoursHoldPastTheKeyframes() {
    XCTAssertEqual(Sky.color(atElevation: -18), Sky.color(atElevation: -90))
    XCTAssertEqual(Sky.color(atElevation: 12), Sky.color(atElevation: 90))
    XCTAssertNotEqual(Sky.color(atElevation: -18), Sky.color(atElevation: 12))
  }

  func testStarsMatch() {
    XCTAssertEqual(SkyStar.all.count, Self.fixtures.stars.count)
    var mismatches = Mismatches()
    for (index, (star, want)) in zip(SkyStar.all, Self.fixtures.stars).enumerated() {
      mismatches.check(
        star.left == want.left && star.top == want.top && star.size == want.size
          && star.sparkle == want.sparkle && star.brightness == want.brightness
          && star.tint.hex == want.tint && star.twinkle == want.twinkle && star.phase == want.phase,
        "star \(index): got \(star), want \(want)")
    }
    mismatches.report("stars", of: Self.fixtures.stars.count)
  }

  func testCloudsMatch() {
    XCTAssertEqual(SkyCloud.all.count, Self.fixtures.clouds.count)
    for (cloud, want) in zip(SkyCloud.all, Self.fixtures.clouds) {
      XCTAssertEqual(cloud.image, want.image)
      XCTAssertEqual(cloud.top, want.top)
      XCTAssertEqual(cloud.width, want.width)
      XCTAssertEqual(cloud.head, want.head)
      XCTAssertEqual(cloud.opacity, want.opacity)
      XCTAssertEqual(cloud.duration, want.duration)
      XCTAssertEqual(cloud.start, want.start, accuracy: Self.tolerance)
    }
  }

  /// Guards against the fixtures loading but holding nothing to compare:
  /// they must reach both schemes, starlight, and a dusk's mid-tones.
  func testFixturesCoverDayNightAndTwilight() {
    let skies = Self.fixtures.skies.map(\.sky)
    XCTAssertTrue(skies.contains { $0.scheme == "light" })
    XCTAssertTrue(skies.contains { $0.scheme == "dark" })
    XCTAssertTrue(skies.contains { $0.stars == 1 })
    XCTAssertTrue(skies.contains { $0.stars > 0 && $0.stars < 1 })
    XCTAssertTrue(skies.contains { Set($0.glow).count > 1 })
  }
}
