import HorizonTimeKit
import ImageIO
import SwiftUI
import UIKit

/// The site's sky behind the widget (apps/web/src/lib/sky.ts, ported as
/// HorizonTimeKit's `Sky`), painted as the site paints it: a glow round the
/// sun's place in the frame, the sky's dome squashed to fit it, under the
/// paper's grain; by night the stars, each cloud covering the ones behind it;
/// and the clouds, dimmed with the light. The widget holds still, so it is
/// the frame a still image of the site's sky shows: each cloud where its drift
/// has it when the sky appears, each star at the peak of its twinkle.
///
/// The images are the site's own (`apps/web/src/assets/sky`), copied into the
/// widget's bundle by `project.yml`, so the two never drift apart. The clouds
/// are drawn from them differently, though: see `cloudShape`.
struct SkyBackground: View {
  /// Nil until there's a place, where the site keeps its plain ground.
  let sky: Sky?
  /// Where the text sits, as fractions of the frame: stars there are left
  /// out, where one would read as a stray mark on a glyph rather than a star
  /// behind it, as the site's preview image leaves them out of its text.
  let textArea: CGRect

  /// Points of sky to each star. A small widget shows the whole sky, as a
  /// phone's screen does on the site, so it holds about as many stars as the
  /// site shows on a phone, which at the site's own density would leave it
  /// one or two.
  static let starArea = 2_400.0

  /// How much more of each cloud's opacity the widget shows than the site.
  ///
  /// The site's clouds are a pale blue-white, a few steps off the midday sky
  /// (`#c5eafb`), at half opacity over the whole screen: a wash, there to be
  /// felt more than seen. The widget is a tenth of that screen, so each cloud
  /// is a few dozen points across, and a wash that size reads as nothing. So
  /// the widget draws each cloud's shape in white (`cloudShape`), which is
  /// clear of every sky the keyframes paint, and nearer to opaque, which
  /// keeps the sky's colour out of it. The site's own opacities still set
  /// the clouds' order, and `Sky.clouds` still fades them into the night.
  static let cloudGain = 1.8

  @Environment(\.displayScale) private var displayScale

  var body: some View {
    GeometryReader { geometry in
      let size = geometry.size
      ZStack(alignment: .topLeading) {
        ground
        if let paper = SkyImages.image("paper-noise") {
          Image(uiImage: paper).resizable(resizingMode: .tile)
        }
        if let sky {
          if sky.stars > 0 {
            stars(sky, in: size)
              .mask { cloudCover(in: size) }
          }
          clouds(sky, in: size)
        }
      }
      .frame(width: size.width, height: size.height)
    }
  }

  // MARK: Ground

  @ViewBuilder private var ground: some View {
    if let sky {
      // The ellipse fills the frame as the site's `ellipse R R` does: its
      // radii are fractions of the frame's width and height.
      EllipticalGradient(
        stops: sky.glow.enumerated().map { index, color in
          Gradient.Stop(color: Color(color), location: Double(index) / Double(sky.glow.count - 1))
        },
        center: UnitPoint(x: sky.glowCentre.x, y: sky.glowCentre.y),
        startRadiusFraction: 0,
        endRadiusFraction: sky.glowCentre.reach
      )
    } else {
      Color.white
    }
  }

  // MARK: Stars

  private func stars(_ sky: Sky, in size: CGSize) -> some View {
    let shown = SkyStar.all
      .prefix(SkyStar.count(width: size.width, height: size.height, area: Self.starArea))
      .filter { !textArea.contains(CGPoint(x: $0.left / 100, y: $0.top / 100)) }
    return ZStack(alignment: .topLeading) {
      ForEach(shown, id: \.self) { star in
        StarView(star: star)
          .opacity(star.brightness * sky.stars)
          .position(x: star.left / 100 * size.width, y: star.top / 100 * size.height)
      }
    }
    .frame(width: size.width, height: size.height)
  }

  /// The clouds' shapes cut out of an otherwise full mask, at each image's
  /// own alpha rather than the cloud's opacity: a star behind a cloud's body
  /// is gone, one under its soft edge dimmed, which the cloud itself, all but
  /// clear at night, could not do.
  private func cloudCover(in size: CGSize) -> some View {
    ZStack(alignment: .topLeading) {
      Rectangle()
      ForEach(SkyCloud.all, id: \.self) { cloud in
        cloudShape(cloud, in: size)
          .blendMode(.destinationOut)
      }
    }
    .compositingGroup()
  }

  // MARK: Clouds

  /// Each at its own opacity, raised for the widget (`cloudGain`) and
  /// dimmed by how dark the sky is.
  private func clouds(_ sky: Sky, in size: CGSize) -> some View {
    ZStack(alignment: .topLeading) {
      ForEach(SkyCloud.all, id: \.self) { cloud in
        cloudShape(cloud, in: size)
          .opacity(min(cloud.opacity * Self.cloudGain, 1) * sky.clouds)
      }
    }
    .frame(width: size.width, height: size.height, alignment: .topLeading)
  }

  /// The cloud's shape in white: the site's image is the mask, so the edge
  /// is the art's, but the body is white rather than the image's pale blue,
  /// which the midday sky would swallow at the widget's size (see
  /// `cloudGain`).
  @ViewBuilder private func cloudShape(_ cloud: SkyCloud, in size: CGSize) -> some View {
    let width = cloud.width / 100 * size.width
    // Decoded at the size it's drawn: a widget's view is archived with its
    // images, and the site's full-size clouds are many times too large.
    if let image = SkyImages.image(cloud.image, pixelWidth: Int((width * displayScale).rounded(.up))) {
      Color.white
        .frame(width: width, height: width * image.size.height / image.size.width)
        .mask { Image(uiImage: image).resizable() }
        .offset(x: cloud.start / 100 * size.width, y: cloud.top / 100 * size.height)
    }
  }
}

/// One star as the site draws it: a dot, a point of light with a soft halo,
/// or a sparkle, its rays over a faint glow.
private struct StarView: View {
  let star: SkyStar

  var body: some View {
    let tint = Color(star.tint)
    let size = star.size
    Group {
      if star.sparkle {
        ZStack {
          Circle()
            .fill(
              RadialGradient(
                colors: [tint.opacity(0.4), tint.opacity(0)], center: .center, startRadius: 0,
                endRadius: size / 2))
          SparkleShape()
            .fill(tint)
            .shadow(color: tint, radius: 0.5)
        }
      } else {
        Circle()
          .fill(tint)
          .shadow(color: tint.opacity(0.6), radius: size / 2)
      }
    }
    .frame(width: size, height: size)
  }
}

/// The site's four-pointed sparkle (`SPARKLE_PATH`), its sides drawn in
/// toward the centre so it is all rays.
struct SparkleShape: Shape {
  func path(in rect: CGRect) -> Path {
    // The site draws it in a box from -1 to 1 each way.
    func point(_ x: Double, _ y: Double) -> CGPoint {
      CGPoint(x: rect.midX + x * rect.width / 2, y: rect.midY + y * rect.height / 2)
    }
    let pinch = 0.07
    var path = Path()
    path.move(to: point(0, -1))
    path.addCurve(to: point(1, 0), control1: point(pinch, -pinch), control2: point(pinch, -pinch))
    path.addCurve(to: point(0, 1), control1: point(pinch, pinch), control2: point(pinch, pinch))
    path.addCurve(to: point(-1, 0), control1: point(-pinch, pinch), control2: point(-pinch, pinch))
    path.addCurve(to: point(0, -1), control1: point(-pinch, -pinch), control2: point(-pinch, -pinch))
    path.closeSubpath()
    return path
  }
}

/// The site's sky images, decoded from the files in the widget's bundle and
/// kept for as long as the widget's process is.
@MainActor
enum SkyImages {
  private static var cache: [String: UIImage] = [:]

  /// The site's WebP files on iOS. watchOS's ImageIO opens WebP but can't
  /// decode it, so the watch's build converts them to PNG
  /// (`apps/watch/scripts/sky-images.sh`).
  #if os(watchOS)
    private static let fileExtension = "png"
  #else
    private static let fileExtension = "webp"
  #endif

  /// `name` at one point to each of its pixels, as the site's CSS draws it,
  /// or, given `pixelWidth`, scaled down to that many pixels across. Images
  /// wider than they are tall only, as the clouds are: ImageIO bounds the
  /// longer side.
  static func image(_ name: String, pixelWidth: Int? = nil) -> UIImage? {
    let key = "\(name)@\(pixelWidth ?? 0)"
    if let cached = cache[key] { return cached }
    guard let url = Bundle.main.url(forResource: name, withExtension: fileExtension),
      let source = CGImageSourceCreateWithURL(url as CFURL, nil)
    else { return nil }
    let decoded: CGImage?
    if let pixelWidth {
      // Decoded straight to the smaller size, rather than in full first.
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: max(pixelWidth, 1),
      ]
      decoded = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    } else {
      decoded = CGImageSourceCreateImageAtIndex(source, 0, nil)
    }
    guard let decoded else { return nil }
    let image = UIImage(cgImage: decoded, scale: 1, orientation: .up)
    cache[key] = image
    return image
  }
}

extension Color {
  init(_ color: SkyColor) {
    self.init(
      .sRGB, red: Double(color.red) / 255, green: Double(color.green) / 255,
      blue: Double(color.blue) / 255)
  }
}
