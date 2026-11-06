import HorizonTimeKit
import SwiftUI

// The type and colours the face and the complications share, as the iOS
// widget has them (apps/ios/HorizonTimeWidget/HorizonTimeWidget.swift).

extension Font {
  /// The reading's face. The site sets it in Bitter, a slab serif; the
  /// system's serif is the nearest the watch has without bundling a font.
  static func reading(size: CGFloat) -> Font {
    .system(size: size, weight: .semibold, design: .serif).monospacedDigit()
  }
}

/// The text's colours over the sky, from the site's preview image: its
/// foreground for the reading, the site's thinned ink for the label and the
/// flipside, and a grey for a note in the reading's place.
struct TextColors {
  let primary: Color
  let label: Color
  let secondary: Color

  init(primary: Color, label: Color, secondary: Color) {
    self.primary = primary
    self.label = label
    self.secondary = secondary
  }

  init(_ scheme: SkyScheme) {
    switch scheme {
    case .light:
      let ink = Color(white: 0.07)
      self.init(
        primary: ink, label: ink.opacity(0.55),
        secondary: Color(.sRGB, red: 0.247, green: 0.247, blue: 0.273))
    case .dark:
      let ink = Color(white: 0.98)
      self.init(
        primary: ink, label: ink.opacity(0.62),
        secondary: Color(.sRGB, red: 0.79, green: 0.79, blue: 0.81))
    }
  }

  /// Wherever the system draws the text itself: tinted on a watch face, and
  /// on black in Always On.
  static let system = TextColors(primary: .primary, label: .secondary, secondary: .secondary)
}

extension HorizonCrossing {
  var symbol: String {
    switch self {
    case .sunrise: "sunrise.fill"
    case .sunset: "sunset.fill"
    }
  }
}

extension HorizonTime {
  /// E.g. `4 hours, 30 minutes past sunrise`, for VoiceOver, which would
  /// otherwise read the label as one unfamiliar word.
  var spoken: String {
    let formatter = DateComponentsFormatter()
    formatter.allowedUnits = [.hour, .minute]
    formatter.unitsStyle = .full
    let duration = formatter.string(from: TimeInterval(seconds / 60 * 60)) ?? display
    switch direction {
    case .elapsed: return "\(duration) past \(crossingKind.rawValue)"
    case .countdown: return "\(duration) until \(crossingKind.rawValue)"
    }
  }
}
