import HorizonTimeKit
import ImageIO
import Photos
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// A Lock Screen wallpaper that the clock disappears into while keeping
/// Lock Screen widgets below it readable.
///
/// iOS has no setting that hides the Lock Screen's clock, and Depth Effect
/// won't do it either: iOS turns the effect off when widgets are present or
/// when the subject covers too much of the time. What does work is a clock
/// drawn in a solid colour over a wallpaper matching that colour in the
/// clock zone (the top ~12% of the screen, covering the inline time/date
/// pill and stopping cleanly above the widget row).
///
/// By default, the clock zone is pure black (`#000000`), which turns off
/// those pixels on OLED iPhones, while the area below is Paragonday's teal
/// (`#118080`), light enough against black that Lock Screen widgets stay
/// legible.
///
/// The image is the screen's own size in pixels, in sRGB, and saved as a
/// PNG, so every pixel is the colour the page names, and the colour picker's
/// eyedropper or hex field gives back the same colour.
struct WallpaperColor: Identifiable, Hashable {
  let name: String
  let color: SkyColor

  var id: String { color.hex }

  /// Black first: it stays black however the Lock Screen dims it, as it
  /// does under notifications and with Always On, where a lighter colour
  /// could dim apart from the clock over it. Then the site's sky, from night
  /// to day, each at a keyframe of its sky (apps/web/src/lib/sky.ts), and
  /// last Paragonday's teal, the default below the clock.
  static let presets: [WallpaperColor] = [
    WallpaperColor(name: "Black", color: SkyColor(red: 0, green: 0, blue: 0)),
    WallpaperColor(name: "Night", color: Sky.color(atElevation: -18)),
    WallpaperColor(name: "Twilight", color: Sky.color(atElevation: -7)),
    WallpaperColor(name: "Dusk", color: Sky.color(atElevation: -4)),
    WallpaperColor(name: "Horizon", color: Sky.color(atElevation: -1)),
    WallpaperColor(name: "Golden Hour", color: Sky.color(atElevation: 4)),
    WallpaperColor(name: "Day", color: Sky.color(atElevation: 12)),
    WallpaperColor(name: "Paragonday", color: paragonday),
  ]

  /// `#118080`, the default below the clock.
  static let paragonday = SkyColor(red: 0x11, green: 0x80, blue: 0x80)

  /// The preset's name for `color`, or nil for a colour of the person's own.
  static func name(of color: SkyColor) -> String? {
    presets.first { $0.color == color }?.name
  }
}

extension SkyColor {
  /// `0xrrggbb`, as the app's defaults keep the colour.
  fileprivate init(rgb: Int) {
    self.init(
      red: UInt8(rgb >> 16 & 0xff), green: UInt8(rgb >> 8 & 0xff), blue: UInt8(rgb & 0xff))
  }

  fileprivate var rgb: Int { Int(red) << 16 | Int(green) << 8 | Int(blue) }

  /// `color` in sRGB, each channel clipped to sRGB's range and rounded to a
  /// whole step of 255, which is what the image can hold. The picker offers
  /// Display P3, wider than sRGB, so a colour from it can land a step or so
  /// from where it was picked.
  fileprivate init?(_ color: Color) {
    guard let srgb = CGColorSpace(name: CGColorSpace.sRGB),
      let converted = UIColor(color).cgColor.converted(
        to: srgb, intent: .relativeColorimetric, options: nil),
      let components = converted.components, components.count >= 3
    else { return nil }
    func channel(_ value: CGFloat) -> UInt8 { UInt8((min(max(value, 0), 1) * 255).rounded()) }
    self.init(red: channel(components[0]), green: channel(components[1]), blue: channel(components[2]))
  }

  /// The hex the colour picker takes, without its `#`.
  fileprivate var pickerHex: String { String(hex.dropFirst()).uppercased() }
}

extension Color {
  fileprivate init(sRGB color: SkyColor) {
    self.init(
      .sRGB, red: Double(color.red) / 255, green: Double(color.green) / 255,
      blue: Double(color.blue) / 255)
  }
}

/// The wallpaper image itself.
enum LockScreenWallpaper {
  /// Fraction of the screen height from the top edge down to the gap
  /// between the inline time/date pill and the Lock Screen widget row.
  static let clockZoneFraction: CGFloat = 0.128

  /// Fraction of the screen height from the top edge down to just above the
  /// bottom Lock Screen widget row (above flashlight and camera).
  static let lowWidgetZoneFraction: CGFloat = 0.7762

  /// Height in points of the band behind the widgets: half of the 172pt
  /// two-row band it started as.
  static let widgetRowHeightPoints: CGFloat = 82

  /// How far the band sits in from each side of the screen, and the curve of
  /// its corners, as fractions of the screen's width: the Lock Screen's
  /// widget outline (about 21pt in and 20pt round on a 402pt-wide screen).
  static let widgetInsetFraction: CGFloat = 0.0532
  static let widgetCornerFraction: CGFloat = 0.05

  /// Fraction of the screen height one widget row takes on this device, so
  /// the band below the clock is exactly as tall as the widgets in it.
  @MainActor static func widgetRowFraction() -> CGFloat {
    let screen = UIApplication.shared.connectedScenes.lazy
      .compactMap { ($0 as? UIWindowScene)?.screen }
      .first
    guard let bounds = screen?.bounds, bounds.height > 0 else { return 0.0892 }
    return widgetRowHeightPoints / max(bounds.width, bounds.height)
  }

  /// The size of this device's Lock Screen in pixels: the screen's own
  /// pixels on iPhone, portrait. An iPad's Lock Screen turns with it, so
  /// there it's a square as wide as the screen is long, which fills either
  /// way round without being scaled up.
  @MainActor static func pixelSize() -> CGSize? {
    let screen = UIApplication.shared.connectedScenes.lazy
      .compactMap { ($0 as? UIWindowScene)?.screen }
      .first
    // `nativeBounds` is the screen in portrait, in pixels, whichever way
    // the device is held.
    guard let bounds = screen?.nativeBounds, bounds.width > 0, bounds.height > 0 else { return nil }
    if UIDevice.current.userInterfaceIdiom == .pad {
      let side = max(bounds.width, bounds.height)
      return CGSize(width: side, height: side)
    }
    return bounds.size
  }

  /// The display's corner radius in pixels, matched to the current device's
  /// hardware screen curvature so the clock-zone arch mirrors the bezel.
  @MainActor static func cornerRadiusPixels() -> CGFloat {
    guard let scene = UIApplication.shared.connectedScenes.lazy
      .compactMap({ $0 as? UIWindowScene })
      .first
    else { return 0 }
    let screen = scene.screen
    let native = screen.nativeBounds
    let scale = screen.nativeScale
    guard native.width > 0, native.height > 0, scale > 0 else { return 0 }

    let hasHomeIndicator = scene.windows.first?.safeAreaInsets.bottom ?? 0 > 0
    guard hasHomeIndicator else { return 0 }

    if UIDevice.current.userInterfaceIdiom == .pad {
      return 18 * scale
    }

    let pointWidth = min(native.width, native.height) / scale
    let pointHeight = max(native.width, native.height) / scale

    // Exact Apple hardware display corner radii (in points) by portrait size.
    let points: CGFloat =
      switch (Int(pointWidth.rounded()), Int(pointHeight.rounded())) {
      case (375, 812):
        // 12/13 mini (1080×2340 @3x) uses 44pt; X/XS/11 Pro (1125×2436 @3x) uses 39pt.
        native.width <= 1080 ? 44 : 39
      case (414, 896):
        // XR / 11 (@2x) uses 41.5pt; XS Max / 11 Pro Max (@3x) uses 39pt.
        scale < 3 ? 41.5 : 39
      case (390, 844): 47.33
      case (428, 926): 53.33
      case (393, 852), (430, 932): 55
      case (402, 874), (440, 956): 62
      default: pointWidth * 0.145
      }
    return (points * 0.62 * scale).rounded()
  }

  /// A PNG of `size` pixels, tagged sRGB, with `topColor` across the top
  /// `splitFraction` (the clock zone) and below `endFraction` (when `< 1`),
  /// and `bottomColor` across the widget zone between them with continuous
  /// rounded corners matching `cornerRadius` pixels.
  ///
  /// The pixels are written as bytes rather than filled through Core
  /// Graphics, which would carry the colour through floating point and
  /// could round a channel a step away from the one asked for.
  static func png(
    _ topColor: SkyColor,
    below bottomColor: SkyColor,
    splitFraction: CGFloat = clockZoneFraction,
    endFraction: CGFloat = 1,
    cornerRadius: CGFloat = 0,
    size: CGSize
  ) -> Data? {
    let width = Int(size.width)
    let height = Int(size.height)
    guard width > 0, height > 0, let srgb = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue),
      let pixels = context.data
    else { return nil }
    let splitY = min(max(Int((CGFloat(height) * splitFraction).rounded()), 0), height)
    let endY = min(max(Int((CGFloat(height) * endFraction).rounded()), splitY), height)
    let topRow = [UInt8]((0..<width).flatMap { _ in [topColor.red, topColor.green, topColor.blue, 255] })
    let bottomRow =
      bottomColor == topColor
      ? topRow
      : [UInt8]((0..<width).flatMap { _ in [bottomColor.red, bottomColor.green, bottomColor.blue, 255] })
    topRow.withUnsafeBytes { source in
      for y in 0..<splitY {
        (pixels + y * context.bytesPerRow).copyMemory(
          from: source.baseAddress!, byteCount: source.count)
      }
      for y in endY..<height {
        (pixels + y * context.bytesPerRow).copyMemory(
          from: source.baseAddress!, byteCount: source.count)
      }
    }
    bottomRow.withUnsafeBytes { source in
      for y in splitY..<endY {
        (pixels + y * context.bytesPerRow).copyMemory(
          from: source.baseAddress!, byteCount: source.count)
      }
    }

    // A band between two zones is drawn as a card inset from the screen's
    // edges, following the curve of the widgets it sits behind, rather than
    // running edge to edge. Its interior is a flat fill, so the colour stays
    // exact; only the antialiased rim blends.
    let boxed = endY < height && topColor != bottomColor
    if boxed {
      topRow.withUnsafeBytes { source in
        for y in splitY..<endY {
          (pixels + y * context.bytesPerRow).copyMemory(
            from: source.baseAddress!, byteCount: source.count)
        }
      }
      let inset = (CGFloat(width) * widgetInsetFraction).rounded()
      let boxRadius = (CGFloat(width) * widgetCornerFraction).rounded()
      // Core Graphics' origin is the bottom-left corner.
      let rect = CGRect(
        x: inset, y: CGFloat(height - endY), width: CGFloat(width) - inset * 2,
        height: CGFloat(endY - splitY))
      context.setFillColor(
        CGColor(
          colorSpace: srgb,
          components: [
            CGFloat(bottomColor.red) / 255, CGFloat(bottomColor.green) / 255,
            CGFloat(bottomColor.blue) / 255, 1,
          ])!)
      context.addPath(UIBezierPath(roundedRect: rect, cornerRadius: boxRadius).cgPath)
      context.fillPath()
    }

    // Apply continuous corner rounding along the top (and bottom, when
    // banded) of the widget zone. A continuous squircle extends ~1.53x the
    // nominal radius along each edge.
    let bandHeight = endY - splitY
    let hasBottomEdge = endY < height
    let maxCornerExtent = hasBottomEdge ? CGFloat(bandHeight) / 3.2 : CGFloat(bandHeight) / 1.6
    let radius = min(cornerRadius, CGFloat(width) / 2, maxCornerExtent)
    let curveRows = min(Int((radius * 1.6).rounded()), hasBottomEdge ? bandHeight / 2 : bandHeight)
    if radius > 0, curveRows > 0, topColor != bottomColor, !boxed,
      let maskBytes = cornerMask(width: width, height: curveRows, radius: radius)
    {
      func blendMaskRow(targetY: Int, maskRow: Int) {
        let rowPtr = (pixels + targetY * context.bytesPerRow)
          .assumingMemoryBound(to: UInt8.self)
        let maskOffset = maskRow * width
        for x in 0..<width {
          let alpha = maskBytes[maskOffset + x]
          if alpha == 255 { continue }
          let p = rowPtr + x * 4
          if alpha == 0 {
            p[0] = topColor.red
            p[1] = topColor.green
            p[2] = topColor.blue
          } else {
            let a = Int(alpha)
            let inv = 255 - a
            p[0] = UInt8((Int(bottomColor.red) * a + Int(topColor.red) * inv + 127) / 255)
            p[1] = UInt8((Int(bottomColor.green) * a + Int(topColor.green) * inv + 127) / 255)
            p[2] = UInt8((Int(bottomColor.blue) * a + Int(topColor.blue) * inv + 127) / 255)
          }
        }
      }

      for dy in 0..<curveRows {
        blendMaskRow(targetY: splitY + dy, maskRow: dy)
        if hasBottomEdge {
          blendMaskRow(targetY: endY - 1 - dy, maskRow: dy)
        }
      }
    }

    guard let image = context.makeImage() else { return nil }
    let data = NSMutableData()
    guard
      let destination = CGImageDestinationCreateWithData(
        data as CFMutableData, UTType.png.identifier as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return data as Data
  }

  /// Renders a grayscale mask of the top `height` rows of Apple's continuous
  /// rounded rectangle (255 = inside the bottom zone, 0 = outside).
  /// `UIBezierPath(roundedRect:cornerRadius:)` uses continuous curvature,
  /// unlike `byRoundingCorners:cornerRadii:` which uses circular arcs.
  private static func cornerMask(width: Int, height: Int, radius: CGFloat) -> [UInt8]? {
    guard width > 0, height > 0, radius > 0,
      let gray = CGColorSpace(name: CGColorSpace.genericGrayGamma2_2)
    else { return nil }
    var buffer = [UInt8](repeating: 0, count: width * height)
    let ok = buffer.withUnsafeMutableBytes { ptr -> Bool in
      guard
        let ctx = CGContext(
          data: ptr.baseAddress, width: width, height: height, bitsPerComponent: 8,
          bytesPerRow: width, space: gray, bitmapInfo: CGImageAlphaInfo.none.rawValue)
      else { return false }
      // Flip so y=0 is the top edge of the rounded rect.
      ctx.translateBy(x: 0, y: CGFloat(height))
      ctx.scaleBy(x: 1, y: -1)
      let rect = CGRect(x: 0, y: 0, width: CGFloat(width), height: max(CGFloat(height) * 2, radius * 4))
      let path = UIBezierPath(roundedRect: rect, cornerRadius: radius)
      ctx.addPath(path.cgPath)
      ctx.setFillColor(gray: 1, alpha: 1)
      ctx.fillPath()
      return true
    }
    return ok ? buffer : nil
  }

  enum SaveError: LocalizedError {
    case denied
    case unrenderable

    var errorDescription: String? {
      switch self {
      case .denied: "Horizon Time & Calendar isn't allowed to add to your photos."
      case .unrenderable: "The wallpaper couldn't be made."
      }
    }
  }

  /// Saves the zoned wallpaper to the person's photo library, at this
  /// device's size, asking first for leave to add photos, and only to add
  /// them: the app never sees what's there.
  ///
  /// Saved as the PNG's own bytes, rather than through
  /// `UIImageWriteToSavedPhotosAlbum`, which takes a `UIImage` and may
  /// encode it again in a lossy format.
  static func save(
    _ topColor: SkyColor,
    below bottomColor: SkyColor,
    splitFraction: CGFloat = clockZoneFraction,
    endFraction: CGFloat = 1,
    cornerRadius: CGFloat = 0,
    size: CGSize
  ) async throws {
    switch await PHPhotoLibrary.requestAuthorization(for: .addOnly) {
    case .authorized, .limited: break
    default: throw SaveError.denied
    }
    let png = await Task.detached(priority: .userInitiated) {
      Self.png(
        topColor, below: bottomColor, splitFraction: splitFraction,
        endFraction: endFraction, cornerRadius: cornerRadius, size: size)
    }.value
    guard let png else { throw SaveError.unrenderable }
    try await PHPhotoLibrary.shared().performChanges {
      let options = PHAssetResourceCreationOptions()
      options.originalFilename = "Horizon Time Lock Screen.png"
      PHAssetCreationRequest.forAsset().addResource(with: .photo, data: png, options: options)
    }
  }
}

/// Settings' page for the wallpaper: the clock zone colour, the background
/// colour below it, a button that saves it to Photos, and the steps that set
/// it up with the clock to match.
struct LockScreenWallpaperView: View {
  enum WidgetPlacement: String, CaseIterable {
    case high
    case low

    var title: String {
      switch self {
      case .high: "Up High"
      case .low: "Down Low"
      }
    }

    var splitFraction: CGFloat {
      switch self {
      case .high: LockScreenWallpaper.clockZoneFraction
      case .low: LockScreenWallpaper.lowWidgetZoneFraction
      }
    }

    func endFraction(rowFraction: CGFloat) -> CGFloat {
      switch self {
      case .high: 1
      case .low: splitFraction + rowFraction
      }
    }
  }

  /// `0xrrggbb`. Black by default so OLED pixels in the clock zone turn off.
  @AppStorage("lockScreenWallpaperColor") private var storedClockColor = 0x000000
  /// `0xrrggbb`. Paragonday's teal by default, so widgets below stay readable.
  @AppStorage("lockScreenWallpaperBodyColor") private var storedBodyColor =
    WallpaperColor.paragonday.rgb
  @AppStorage("lockScreenWidgetPlacement") private var storedPlacement = WidgetPlacement.low.rawValue

  @State private var pixelSize: CGSize?
  @State private var cornerRadius: CGFloat = 0
  @State private var rowFraction: CGFloat = 0.0892
  @State private var status: Status = .idle
  @State private var copied = false
  @State private var resetCopyTask: Task<Void, Never>?

  private enum Status: Equatable {
    case idle
    case saving
    case saved
    case denied
    case failed(String)
  }

  private var clockColor: SkyColor { SkyColor(rgb: storedClockColor) }
  private var bodyColor: SkyColor { SkyColor(rgb: storedBodyColor) }
  private var placement: WidgetPlacement { WidgetPlacement(rawValue: storedPlacement) ?? .high }

  private var placementBinding: Binding<WidgetPlacement> {
    Binding {
      placement
    } set: { selected in
      storedPlacement = selected.rawValue
      if status != .saving { status = .idle }
    }
  }

  private var pickedClockColor: Binding<Color> {
    Binding {
      Color(sRGB: clockColor)
    } set: { picked in
      if let picked = SkyColor(picked) { selectClock(picked) }
    }
  }

  private var pickedBodyColor: Binding<Color> {
    Binding {
      Color(sRGB: bodyColor)
    } set: { picked in
      if let picked = SkyColor(picked) { selectBody(picked) }
    }
  }

  var body: some View {
    List {
      Section {
        WallpaperPreview(
          clockColor: clockColor,
          bodyColor: bodyColor,
          splitFraction: placement.splitFraction,
          endFraction: placement.endFraction(rowFraction: rowFraction),
          cornerRadius: cornerRadius,
          pixelSize: pixelSize
        )
        .animation(.spring(duration: 0.3), value: placement)
        .frame(maxWidth: .infinity)
        .listRowBackground(Color.clear)
      }

      Section {
        Picker("Widget Position", selection: placementBinding) {
          ForEach(WidgetPlacement.allCases, id: \.self) { option in
            Text(option.title).tag(option)
          }
        }
        .pickerStyle(.segmented)
      } header: {
        Text("Widget Position")
      } footer: {
        Text(
          placement == .high
            ? "Switches right below the clock for a top-row widget."
            : "Frames a bottom-row widget so the clock and bottom buttons stay in the top color."
        )
      }

      ColorPickerSection(
        title: "Clock Zone (Top)",
        selected: clockColor,
        pickedColor: pickedClockColor,
        onSelect: selectClock,
        footerText:
          "\(WallpaperColor.name(of: clockColor) ?? "Your color"), \(clockColor.hex.uppercased()). Black hides the clock best and turns off OLED pixels in the clock area."
      )

      ColorPickerSection(
        title: "Widgets & Background (Below)",
        selected: bodyColor,
        pickedColor: pickedBodyColor,
        onSelect: selectBody,
        footerText:
          "\(WallpaperColor.name(of: bodyColor) ?? "Your color"), \(bodyColor.hex.uppercased()). Shown below the clock so your Lock Screen widgets stay readable."
      )

      Section {
        Button(action: save) {
          HStack {
            Label {
              Text(status == .saved ? "Saved to Photos" : "Save to Photos")
            } icon: {
              Image(systemName: status == .saved ? "checkmark.circle.fill" : "square.and.arrow.down")
                .foregroundStyle(status == .saved ? Color.green : Color.accentColor)
                .contentTransition(.symbolEffect(.replace))
            }
            Spacer()
            if status == .saving { ProgressView() }
          }
          .animation(.spring(duration: 0.3), value: status)
        }
        .disabled(status == .saving || pixelSize == nil)
        .sensoryFeedback(.success, trigger: status == .saved)
      } footer: {
        footer
      }

      Section {
        Step(number: 1) {
          Text("In Photos, open the wallpaper, tap \(Image(systemName: "square.and.arrow.up")), then Use as Wallpaper.")
        }
        Step(number: 2) {
          if #available(iOS 26, *) {
            Text("Tap the time, and choose Solid rather than Glass, which lets the wallpaper show through.")
          } else {
            Text("Tap the time. Skip the first color, which blends with the wallpaper.")
          }
        }
        Step(number: 3) {
          Text("Tap the color wheel at the end of the colors, then the eyedropper, and tap the top zone. Or, under Sliders, enter \(clockColor.pickerHex) as an sRGB hex color.")
        }
        Button(action: copyHex) {
          Label {
            Text(copied ? "Copied \(clockColor.pickerHex)" : "Copy \(clockColor.pickerHex)")
          } icon: {
            Image(systemName: copied ? "checkmark.circle.fill" : "doc.on.doc")
              .foregroundStyle(copied ? Color.green : Color.accentColor)
              .contentTransition(.symbolEffect(.replace))
          }
          .animation(.spring(duration: 0.3), value: copied)
        }
        .sensoryFeedback(.success, trigger: copied) { _, isCopied in isCopied }
        Step(number: 4) {
          Text("Tap Done. If the time comes back in another color, tap it and choose the color again.")
        }
      } header: {
        Text("Then, Match the Clock")
      } footer: {
        Text("iOS can't hide the clock, so this paints it the top zone's color while leaving widgets below it visible.")
      }
    }
    .navigationTitle("Lock Screen Wallpaper")
    .navigationBarTitleDisplayMode(.inline)
    .onAppear {
      pixelSize = LockScreenWallpaper.pixelSize()
      cornerRadius = LockScreenWallpaper.cornerRadiusPixels()
      rowFraction = LockScreenWallpaper.widgetRowFraction()
    }
  }

  @ViewBuilder private var footer: some View {
    switch status {
    case .saved:
      Text("Saved to Photos.")
    case .denied:
      VStack(alignment: .leading, spacing: 4) {
        Text("Horizon Time & Calendar isn't allowed to add to your photos.")
        Button("Open Settings") {
          if let url = URL(string: UIApplication.openSettingsURLString) {
            UIApplication.shared.open(url)
          }
        }
        .font(.footnote)
      }
    case .failed(let message):
      Text(message)
    case .idle, .saving:
      if let pixelSize {
        Text("\(Int(pixelSize.width)) × \(Int(pixelSize.height)) pixels, this \(UIDevice.current.model)'s Lock Screen.")
      }
    }
  }

  private func selectClock(_ selected: SkyColor) {
    storedClockColor = selected.rgb
    if status != .saving { status = .idle }
    resetCopyTask?.cancel()
    copied = false
  }

  private func copyHex() {
    UIPasteboard.general.string = clockColor.pickerHex
    copied = true
    resetCopyTask?.cancel()
    resetCopyTask = Task {
      try? await Task.sleep(for: .seconds(2))
      guard !Task.isCancelled else { return }
      copied = false
    }
  }

  private func selectBody(_ selected: SkyColor) {
    storedBodyColor = selected.rgb
    if status != .saving { status = .idle }
  }

  private func save() {
    guard let pixelSize else { return }
    let topColor = clockColor
    let bottomColor = bodyColor
    let split = placement.splitFraction
    let end = placement.endFraction(rowFraction: rowFraction)
    let radius = cornerRadius
    status = .saving
    Task {
      do {
        try await LockScreenWallpaper.save(
          topColor, below: bottomColor, splitFraction: split, endFraction: end,
          cornerRadius: radius, size: pixelSize)
        status = .saved
      } catch LockScreenWallpaper.SaveError.denied {
        status = .denied
      } catch {
        status = .failed(error.localizedDescription)
      }
    }
  }
}

private struct ColorPickerSection: View {
  let title: String
  let selected: SkyColor
  let pickedColor: Binding<Color>
  let onSelect: (SkyColor) -> Void
  let footerText: String

  var body: some View {
    Section {
      LazyVGrid(columns: [GridItem(.adaptive(minimum: 40), spacing: 14)], spacing: 14) {
        ForEach(WallpaperColor.presets) { preset in
          Swatch(preset: preset, isSelected: preset.color == selected) { onSelect(preset.color) }
        }
      }
      .padding(.vertical, 8)
      ColorPicker("Another Color", selection: pickedColor, supportsOpacity: false)
    } header: {
      Text(title)
    } footer: {
      Text(footerText)
    }
  }
}

/// The wallpaper as a small screen of this device's shape, showing the
/// flat clock zone above and the contrasting widget area below with the
/// live Horizon Time Lock Screen widget imposed on it.
private struct WallpaperPreview: View {
  let clockColor: SkyColor
  let bodyColor: SkyColor
  let splitFraction: CGFloat
  let endFraction: CGFloat
  let cornerRadius: CGFloat
  let pixelSize: CGSize?

  @Environment(LocationModel.self) private var location

  private static let samplePlace = HorizonCoordinates(latitude: 45.76, longitude: 4.84)

  var body: some View {
    let aspect = pixelSize.map { $0.width / $0.height } ?? 9 / 19.5
    TimelineView(.periodic(from: .now, by: 60)) { context in
      let place = location.coordinates ?? Self.samplePlace
      let reading = HorizonTime.at(context.date, place)
      let flipside = HorizonTime.flipside(at: context.date, place)
      let tint = Color(sRGB: clockColor)

      GeometryReader { geo in
        let splitY = geo.size.height * splitFraction
        let endY = geo.size.height * endFraction
        let hasBottomEdge = endFraction < 1
        let scale = pixelSize.map { geo.size.height / $0.height } ?? 0
        let previewCorner = cornerRadius * scale
        let boxInset = hasBottomEdge ? geo.size.width * LockScreenWallpaper.widgetInsetFraction : 0
        let boxCorner = hasBottomEdge ? geo.size.width * LockScreenWallpaper.widgetCornerFraction : previewCorner
        ZStack(alignment: .top) {
          Color(sRGB: clockColor)
          UnevenRoundedRectangle(
            topLeadingRadius: boxCorner,
            bottomLeadingRadius: hasBottomEdge ? boxCorner : 0,
            bottomTrailingRadius: hasBottomEdge ? boxCorner : 0,
            topTrailingRadius: boxCorner,
            style: .continuous
          )
          .fill(Color(sRGB: bodyColor))
          .frame(height: max(endY - splitY, 0))
          .padding(.horizontal, boxInset)
          .overlay(alignment: .topLeading) {
            VStack(alignment: .leading, spacing: 0) {
              if let reading {
                Text(
                  "\(Text(reading.display).foregroundStyle(tint)) \(Text(reading.label.rawValue).font(.system(size: 7, weight: .bold, design: .rounded)).foregroundStyle(tint.opacity(0.7)))"
                )
                .font(.system(size: 14, weight: .bold, design: .rounded).monospacedDigit())
                if let flipside {
                  Text(flipside.text)
                    .font(.system(size: 7, weight: .bold, design: .rounded).monospacedDigit())
                    .foregroundStyle(tint.opacity(0.7))
                    .padding(.top, 1)
                }
              } else {
                Text("Horizon Time")
                  .font(.system(size: 10, weight: .bold, design: .rounded))
                  .foregroundStyle(tint)
              }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .padding(.top, 8)
            .padding(.horizontal, 12)
          }
          .padding(.top, splitY)
        }
        .clipShape(RoundedRectangle(cornerRadius: max(previewCorner, 12), style: .continuous))
        .overlay {
          RoundedRectangle(cornerRadius: max(previewCorner, 12), style: .continuous)
            .strokeBorder(Color(uiColor: .separator), lineWidth: 1)
        }
      }
    }
    .aspectRatio(aspect, contentMode: .fit)
    .frame(height: 260)
    .accessibilityElement()
    .accessibilityLabel(
      "The wallpaper, \(WallpaperColor.name(of: clockColor) ?? "your color") at the top and \(WallpaperColor.name(of: bodyColor) ?? "your color") below"
    )
  }
}

private struct Swatch: View {
  let preset: WallpaperColor
  let isSelected: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Circle()
        .fill(Color(sRGB: preset.color))
        .overlay { Circle().strokeBorder(Color(uiColor: .separator), lineWidth: 1) }
        .padding(4)
        .overlay {
          if isSelected { Circle().strokeBorder(Color.accentColor, lineWidth: 2.5) }
        }
        .frame(width: 44, height: 44)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(preset.name)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
}

/// A numbered step, its number in a circle beside its text.
private struct Step<Content: View>: View {
  let number: Int
  @ViewBuilder let content: Content

  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      Text("\(number)")
        .font(.footnote.weight(.semibold).monospacedDigit())
        .foregroundStyle(.secondary)
        .frame(width: 22, height: 22)
        .background(Circle().fill(Color(uiColor: .tertiarySystemFill)))
      content
    }
  }
}
