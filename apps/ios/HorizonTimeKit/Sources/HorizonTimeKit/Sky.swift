import Foundation

// The sky behind a moment, ported from apps/web/src/lib/sky.ts, which is the
// specification: read it for the reasoning behind each value. This file keeps
// its structure and names so the two can be compared side by side, and
// fixtures/sky.json holds the TypeScript's own answers for the tests to check
// this against.
//
// The colour follows the sun's elevation rather than the clock: blue by day,
// warm either side of a crossing, rose and then lavender through twilight,
// deep at night. And the sky is painted as a glow round the sun's place on
// it, the sky's dome squashed to fit the frame: east on the left, west on the
// right, the zenith at the top and the horizon along the bottom. So the glow
// rises out of the bottom-left corner and sets into the bottom-right.

/// Light while the sky is pale enough for dark text, dark after.
public enum SkyScheme: String, Sendable {
  case light, dark
}

/// A point in a frame the sky fills, as fractions of its width and height
/// from its top-left corner.
public struct SkyPoint: Hashable, Sendable {
  public var x: Double
  public var y: Double

  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }
}

/// A colour as the site writes it, `#rrggbb`: gamma-encoded sRGB, a whole
/// step of 255 in each channel.
public struct SkyColor: Hashable, Sendable {
  public let red: UInt8
  public let green: UInt8
  public let blue: UInt8

  public init(red: UInt8, green: UInt8, blue: UInt8) {
    self.red = red
    self.green = green
    self.blue = blue
  }

  /// From `#rrggbb`.
  init(hex: String) {
    let value = UInt32(hex.dropFirst(), radix: 16)!
    self.init(
      red: UInt8(value >> 16 & 0xff), green: UInt8(value >> 8 & 0xff), blue: UInt8(value & 0xff))
  }

  public var hex: String {
    String(format: "#%02x%02x%02x", Int(red), Int(green), Int(blue))
  }
}

/// Where a glow sits in its frame: the sun's place, with `y` past 1 for a sun
/// below the horizon, and its reach, the distance from there to the frame's
/// farthest corner, where the glow's last colour lands. All three are
/// fractions of the frame's width and height, so the glow is an ellipse
/// stretched as the frame is.
public struct GlowCentre: Hashable, Sendable {
  public let x: Double
  public let y: Double
  public let reach: Double
}

/// The sky at one moment, and the scheme text reads in under it.
public struct Sky: Hashable, Sendable {
  /// Read from the sky's colour behind the focus it was asked for.
  public let scheme: SkyScheme
  /// The sky's colour behind that focus.
  public let color: SkyColor
  /// The sky across the whole frame: `glowStops` colours, from the sun's
  /// place out to the frame's farthest corner, evenly spaced.
  public let glow: [SkyColor]
  public let glowCentre: GlowCentre
  /// How much of each cloud's own opacity shows, 0–1.
  public let clouds: Double
  /// How much of each star's own brightness shows, 0–1.
  public let stars: Double

  /// How many colours the glow is sampled at.
  public static let glowStops = 17

  /// Where the site's content sits, and the default focus.
  public static let focus = SkyPoint(x: 0.5, y: 0.5)

  /// The sky over `coordinates` at `moment`, its scheme read from the colour
  /// behind `focus`.
  public static func at(
    _ moment: Date, _ coordinates: HorizonCoordinates, focus: SkyPoint = Sky.focus
  ) -> Sky {
    let (altitude, azimuth) = SunCalc.position(
      atMs: epochMs(moment), latitude: coordinates.latitude, longitude: coordinates.longitude)

    // The sun's place in the frame, east on the left, its easting flattened
    // by its height.
    let x = (1 - sin(azimuth * rad) * cos(altitude * rad)) / 2
    let y = 1 - altitude / 90
    let reach = hypot(max(x, 1 - x), max(y, 1 - y))

    // The elevation the sky is painted as a given distance out from the sun,
    // 0 at its place and 1 at the frame's farthest corner.
    func turn(_ distance: Double) -> Double {
      tanh(glowSharpness * cos(Double.pi * distance)) / tanh(glowSharpness)
    }
    func seen(_ distance: Double) -> Double {
      altitude + glowSpread * turn(distance)
    }

    let tint = tintAt(seen(hypot(focus.x - x, focus.y - y) / reach))
    let rgb = linearSrgb(tint.color)
    return Sky(
      scheme: luminance(rgb) >= schemeTurn ? .light : .dark,
      color: skyColor(rgb),
      glow: (0..<glowStops).map {
        skyColor(linearSrgb(tintAt(seen(Double($0) / Double(glowStops - 1))).color))
      },
      glowCentre: GlowCentre(x: x, y: y, reach: reach),
      clouds: tint.clouds,
      stars: tint.stars
    )
  }

  /// The colour the sky is painted with the sun at `elevation` degrees, the
  /// same all over: the glow's colour at the sun's own place, less the lift
  /// the glow gives it there. The app's Lock Screen wallpapers are flat
  /// colours taken from it, so they're the site's sky's colours.
  public static func color(atElevation elevation: Double) -> SkyColor {
    skyColor(linearSrgb(tintAt(elevation).color))
  }

  // MARK: Keyframes

  /// A colour as OKLCH: lightness 0–1, chroma, hue in degrees.
  private typealias Oklch = (l: Double, c: Double, h: Double)
  private typealias Lab = (l: Double, a: Double, b: Double)
  private typealias Rgb = (r: Double, g: Double, b: Double)

  private struct Keyframe {
    /// The sun's elevation, in degrees above the horizon.
    let elevation: Double
    let color: Oklch
    let clouds: Double
    let stars: Double
  }

  /// Ordered by elevation; blended in OKLab between, held beyond either end.
  private static let keyframes: [Keyframe] = [
    Keyframe(elevation: -18, color: (0.11, 0.03, 265), clouds: 0.12, stars: 1),
    Keyframe(elevation: -12, color: (0.16, 0.04, 282), clouds: 0.18, stars: 0.7),
    Keyframe(elevation: -7, color: (0.32, 0.055, 305), clouds: 0.3, stars: 0.15),
    Keyframe(elevation: -4, color: (0.57, 0.07, 10), clouds: 0.55, stars: 0),
    Keyframe(elevation: -1, color: (0.86, 0.055, 40), clouds: 0.85, stars: 0),
    Keyframe(elevation: 4, color: (0.93, 0.045, 75), clouds: 0.95, stars: 0),
    Keyframe(elevation: 12, color: (0.915, 0.045, 228), clouds: 1, stars: 0),
  ]

  /// The relative luminance at which black text and white text read at the
  /// same contrast: paler than this, dark text reads better.
  private static let schemeTurn = (0.05 * 1.05).squareRoot() - 0.05

  private static let rad = Double.pi / 180

  /// How far, in degrees of elevation, the glow moves the sun.
  private static let glowSpread = 4.0

  /// How sharply the glow turns from the sun's colour to the far corner's.
  private static let glowSharpness = 1.5

  /// The colour, in OKLab, cloud cover and starlight the sky has at a solar
  /// elevation.
  private static func tintAt(_ elevation: Double) -> (color: Lab, clouds: Double, stars: Double) {
    let upper = keyframes.firstIndex { $0.elevation > elevation }
    let (from, to): (Keyframe, Keyframe) =
      switch upper {
      case nil: (keyframes[keyframes.count - 1], keyframes[keyframes.count - 1])
      case 0?: (keyframes[0], keyframes[0])
      case let upper?: (keyframes[upper - 1], keyframes[upper])
      }
    let t =
      from.elevation == to.elevation
      ? 0 : (elevation - from.elevation) / (to.elevation - from.elevation)
    let a = oklab(from.color)
    let b = oklab(to.color)
    return (
      (lerp(a.l, b.l, t), lerp(a.a, b.a, t), lerp(a.b, b.b, t)),
      lerp(from.clouds, to.clouds, t),
      lerp(from.stars, to.stars, t)
    )
  }

  private static func lerp(_ a: Double, _ b: Double, _ t: Double) -> Double {
    a + (b - a) * t
  }

  private static func oklab(_ color: Oklch) -> Lab {
    (color.l, color.c * cos(color.h * rad), color.c * sin(color.h * rad))
  }

  /// OKLab to linear sRGB, by Björn Ottosson's published matrices, each
  /// channel clipped to sRGB.
  private static func linearSrgb(_ lab: Lab) -> Rgb {
    let (l, a, b) = lab
    // `pow` rather than multiplying out, as the JavaScript's `**` is.
    let l_ = pow(l + 0.3963377774 * a + 0.2158037573 * b, 3)
    let m_ = pow(l - 0.1055613458 * a - 0.0638541728 * b, 3)
    let s_ = pow(l - 0.0894841775 * a - 1.291485548 * b, 3)
    func clip(_ v: Double) -> Double { min(max(v, 0), 1) }
    // Each sum in three terms, left to right as the JavaScript's are.
    let r: Double = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_
    let g: Double = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_
    let bl: Double = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
    return (clip(r), clip(g), clip(bl))
  }

  /// WCAG relative luminance of a linear sRGB colour.
  private static func luminance(_ rgb: Rgb) -> Double {
    0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b
  }

  /// Linear sRGB to the site's `#rrggbb`.
  private static func skyColor(_ rgb: Rgb) -> SkyColor {
    func channel(_ c: Double) -> UInt8 {
      let srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * pow(c, 1 / 2.4) - 0.055
      return UInt8(SunCalc.jsRound(srgb * 255))
    }
    return SkyColor(red: channel(rgb.r), green: channel(rgb.g), blue: channel(rgb.b))
  }
}

// MARK: - Stars

/// One star, fixed in the sky.
public struct SkyStar: Hashable, Sendable {
  /// Where its centre sits, as percentages of the frame's width and height.
  public let left: Double
  public let top: Double
  /// Its whole extent, in points: a dot's diameter, or a sparkle's span from
  /// tip to tip.
  public let size: Double
  /// A sparkle, with four rays, rather than a dot. Only the brightest are.
  public let sparkle: Bool
  /// Its opacity at full night, at the peak of its twinkle; `Sky.stars`
  /// scales it.
  public let brightness: Double
  /// From blue-white to pale gold.
  public let tint: SkyColor
  /// Seconds one twinkle takes.
  public let twinkle: Double
  /// How far into its twinkle the star is when the sky appears, 0–1.
  public let phase: Double

  /// Points of sky to each star on the site: a frame shows as many as fit
  /// its area at this density.
  public static let area = 22_000.0

  /// Every star there is, the first ones spread evenly over the sky however
  /// many are taken: placed along a Halton sequence, and everything else
  /// drawn from a seeded generator, so every sky shows the same stars.
  public static let all: [SkyStar] = {
    var random = Mulberry32(seed: 0x5ca77e)
    let tints = ["#fffaf0", "#eef3ff", "#fff1dc"].map(SkyColor.init(hex:))
    return (0..<100).map { i in
      let x = halton(i + 1, base: 2)
      let y = halton(i + 1, base: 3)
      let magnitude = pow(random.next(), 3)
      let sparkle = magnitude > 0.42
      // Dimmer toward the horizon, where a star is seen through more air.
      let horizon = 1 - 0.55 * pow(y, 2)
      let tint = random.next()
      return SkyStar(
        left: round2(x * 100),
        top: round2(y * 100),
        size: round2(sparkle ? 8 + 10 * magnitude : 1.5 + 2.5 * magnitude),
        sparkle: sparkle,
        brightness: round2((0.5 + 0.5 * magnitude) * horizon),
        tint: tints[tint < 0.6 ? 0 : tint < 0.85 ? 1 : 2],
        twinkle: round2(3 + 4 * random.next()),
        phase: round2(random.next())
      )
    }
  }()

  /// How many of `all` a frame `width` by `height` shows, at `area` points
  /// of sky to each star.
  public static func count(width: Double, height: Double, area: Double = SkyStar.area) -> Int {
    min(all.count, Int(SunCalc.jsRound(width * height / area)))
  }

  /// The `index`th term of the Halton sequence in `base`, in [0, 1).
  private static func halton(_ index: Int, base: Int) -> Double {
    var result = 0.0
    var f = 1 / Double(base)
    var i = index
    while i > 0 {
      result += f * Double(i % base)
      f /= Double(base)
      i /= base
    }
    return result
  }

  /// `+value.toFixed(2)`, for a value that isn't negative: the nearest
  /// hundredth to the double's exact value, a tie going up. `printf`'s own
  /// `%.2f` takes a tie to even instead, and ties are common here, since a
  /// base-2 Halton coordinate is a sum of halves: 0.03125 is 3.125%. So the
  /// tie is decided from the exact decimal expansion, which `printf` writes
  /// out in full given enough places.
  private static func round2(_ value: Double) -> Double {
    precondition(value >= 0)
    let exact = String(format: "%.60f", value).split(separator: ".")
    let fraction = Array(exact[1])
    var hundredths = Int(exact[0])! * 100 + Int(String(fraction[0..<2]))!
    // At or past halfway to the next hundredth.
    if fraction[2] >= "5" { hundredths += 1 }
    // Correctly rounded, so the same double as parsing the decimal.
    return Double(hundredths) / 100
  }
}

/// The site's small seeded generator of numbers in [0, 1). JavaScript's
/// `| 0`, `>>>` and `Math.imul` are all 32-bit two's complement, which
/// wrapping arithmetic on `UInt32` reproduces bit for bit.
private struct Mulberry32 {
  var seed: UInt32

  mutating func next() -> Double {
    seed = seed &+ 0x6d2b_79f5
    var t = (seed ^ (seed >> 15)) &* (1 | seed)
    t = (t &+ ((t ^ (t >> 7)) &* (61 | t))) ^ t
    return Double(t ^ (t >> 14)) / 4_294_967_296
  }
}

// MARK: - Clouds

/// One cloud. On the site each drifts left to right across the sky forever;
/// a still frame shows it where its drift has it when the sky appears.
public struct SkyCloud: Hashable, Sendable {
  /// The site's image, `apps/web/src/assets/sky/<image>.webp`.
  public let image: String
  /// Distance from the top, as a percentage of the frame's height.
  public let top: Double
  /// Width, as a percentage of the frame's width.
  public let width: Double
  /// Seconds into its drift the cloud already is when the sky appears.
  public let head: Double
  /// Its opacity in full daylight; `Sky.clouds` scales it.
  public let opacity: Double
  /// Seconds one crossing takes: larger clouds read as nearer, so drift
  /// faster.
  public let duration: Double

  /// Where a cloud's drift starts and ends, as a percentage of the frame's
  /// width: wholly off its left edge, then wholly off its right.
  public static let driftFrom = -45.0
  public static let driftTo = 145.0

  private static let driftScale = 10_800.0

  public static let all: [SkyCloud] = [
    SkyCloud(image: "cloud-1", top: 8, width: 12, head: 284, opacity: 0.5),
    SkyCloud(image: "cloud-3", top: 34, width: 28, head: 65, opacity: 0.5),
    SkyCloud(image: "cloud-1", top: 55, width: 9, head: 790, opacity: 0.35),
    SkyCloud(image: "cloud-3", top: 74, width: 15, head: 398, opacity: 0.45),
  ]

  private init(image: String, top: Double, width: Double, head: Double, opacity: Double) {
    self.image = image
    self.top = top
    self.width = width
    self.head = head
    self.opacity = opacity
    duration = SunCalc.jsRound(Self.driftScale / width)
  }

  /// Where the cloud's left edge sits when the sky appears, as a percentage
  /// of the frame's width: the frame a still image of the sky shows.
  public var start: Double {
    Self.driftFrom
      + (Self.driftTo - Self.driftFrom) * (head.truncatingRemainder(dividingBy: duration) / duration)
  }
}
