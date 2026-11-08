import HorizonTimeKit
import ImageIO
import Photos
import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// A Lock Screen wallpaper that the clock disappears into.
///
/// iOS has no setting that hides the Lock Screen's clock, and Depth Effect
/// won't do it either: iOS turns the effect off where the subject would
/// cover too much of the time. What does work is a clock drawn in a solid
/// colour over a wallpaper of exactly that colour. So the wallpaper is one
/// flat colour from edge to edge, which also leaves nothing for the editor's
/// zoom, crop or parallax to move, and no subject for Depth Effect or a
/// Spatial Scene to find. The person then sets the clock to its colour,
/// with the steps on the page.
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
  /// to day, each at a keyframe of its sky (apps/web/src/lib/sky.ts).
  static let presets: [WallpaperColor] = [
    WallpaperColor(name: "Black", color: SkyColor(red: 0, green: 0, blue: 0)),
    WallpaperColor(name: "Night", color: Sky.color(atElevation: -18)),
    WallpaperColor(name: "Twilight", color: Sky.color(atElevation: -7)),
    WallpaperColor(name: "Dusk", color: Sky.color(atElevation: -4)),
    WallpaperColor(name: "Horizon", color: Sky.color(atElevation: -1)),
    WallpaperColor(name: "Golden Hour", color: Sky.color(atElevation: 4)),
    WallpaperColor(name: "Day", color: Sky.color(atElevation: 12)),
  ]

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

  /// A PNG of `size` pixels, every one `color`, tagged sRGB.
  ///
  /// The pixels are written as bytes rather than filled through Core
  /// Graphics, which would carry the colour through floating point and
  /// could round a channel a step away from the one asked for.
  static func png(_ color: SkyColor, size: CGSize) -> Data? {
    let width = Int(size.width)
    let height = Int(size.height)
    guard width > 0, height > 0, let srgb = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue),
      let pixels = context.data
    else { return nil }
    // One row, red, green, blue and an unused byte to each pixel, copied
    // down the image.
    let row = [UInt8]((0..<width).flatMap { _ in [color.red, color.green, color.blue, 255] })
    row.withUnsafeBytes { source in
      for y in 0..<height {
        (pixels + y * context.bytesPerRow).copyMemory(
          from: source.baseAddress!, byteCount: source.count)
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

  /// Saves `color` to the person's photo library, at this device's size,
  /// asking first for leave to add photos, and only to add them: the app
  /// never sees what's there.
  ///
  /// Saved as the PNG's own bytes, rather than through
  /// `UIImageWriteToSavedPhotosAlbum`, which takes a `UIImage` and may
  /// encode it again in a lossy format.
  static func save(_ color: SkyColor, size: CGSize) async throws {
    switch await PHPhotoLibrary.requestAuthorization(for: .addOnly) {
    case .authorized, .limited: break
    default: throw SaveError.denied
    }
    let png = await Task.detached(priority: .userInitiated) { Self.png(color, size: size) }.value
    guard let png else { throw SaveError.unrenderable }
    try await PHPhotoLibrary.shared().performChanges {
      let options = PHAssetResourceCreationOptions()
      options.originalFilename = "Horizon Time Lock Screen.png"
      PHAssetCreationRequest.forAsset().addResource(with: .photo, data: png, options: options)
    }
  }
}

/// Settings' page for the wallpaper: its colour, a button that saves it to
/// Photos, and the steps that set it up with the clock to match.
struct LockScreenWallpaperView: View {
  /// `0xrrggbb`. Black by default (see `WallpaperColor.presets`).
  @AppStorage("lockScreenWallpaperColor") private var storedColor = 0x000000

  @State private var pixelSize: CGSize?
  @State private var status: Status = .idle

  private enum Status: Equatable {
    case idle
    case saving
    case saved
    case denied
    case failed(String)
  }

  private var color: SkyColor { SkyColor(rgb: storedColor) }

  /// The picker's colour, which sets the stored one.
  private var pickedColor: Binding<Color> {
    Binding {
      Color(sRGB: color)
    } set: { picked in
      if let picked = SkyColor(picked) { select(picked) }
    }
  }

  var body: some View {
    List {
      Section {
        WallpaperPreview(color: color, pixelSize: pixelSize)
          .frame(maxWidth: .infinity)
          .listRowBackground(Color.clear)
      }

      Section {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 40), spacing: 14)], spacing: 14) {
          ForEach(WallpaperColor.presets) { preset in
            Swatch(preset: preset, isSelected: preset.color == color) { select(preset.color) }
          }
        }
        .padding(.vertical, 8)
        ColorPicker("Another Color", selection: pickedColor, supportsOpacity: false)
      } header: {
        Text("Color")
      } footer: {
        Text("\(WallpaperColor.name(of: color) ?? "Your color"), \(color.hex.uppercased()). Black hides the clock best: it stays black however the Lock Screen dims.")
      }

      Section {
        Button(action: save) {
          HStack {
            Label("Save to Photos", systemImage: "square.and.arrow.down")
            Spacer()
            if status == .saving { ProgressView() }
          }
        }
        .disabled(status == .saving || pixelSize == nil)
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
          Text("Tap the color wheel at the end of the colors, then the eyedropper, and tap the wallpaper. Or, under Sliders, enter \(color.pickerHex) as an sRGB hex color.")
        }
        Button {
          UIPasteboard.general.string = color.pickerHex
        } label: {
          Label("Copy \(color.pickerHex)", systemImage: "doc.on.doc")
        }
        Step(number: 4) {
          Text("Tap Done. If the time comes back in another color, tap it and choose the color again.")
        }
      } header: {
        Text("Then, Match the Clock")
      } footer: {
        Text("iOS can't hide the clock, so this paints it the wallpaper's color instead.")
      }
    }
    .navigationTitle("Lock Screen Wallpaper")
    .navigationBarTitleDisplayMode(.inline)
    .onAppear { pixelSize = LockScreenWallpaper.pixelSize() }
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

  private func select(_ selected: SkyColor) {
    storedColor = selected.rgb
    // A saved wallpaper was the colour before.
    if status != .saving { status = .idle }
  }

  private func save() {
    guard let pixelSize else { return }
    let color = color
    status = .saving
    Task {
      do {
        try await LockScreenWallpaper.save(color, size: pixelSize)
        status = .saved
      } catch LockScreenWallpaper.SaveError.denied {
        status = .denied
      } catch {
        status = .failed(error.localizedDescription)
      }
    }
  }
}

/// The wallpaper as a small screen of this device's shape, outlined so a
/// colour as dark or as light as the page still shows its edge.
private struct WallpaperPreview: View {
  let color: SkyColor
  let pixelSize: CGSize?

  var body: some View {
    let aspect = pixelSize.map { $0.width / $0.height } ?? 9 / 19.5
    RoundedRectangle(cornerRadius: 22, style: .continuous)
      .fill(Color(sRGB: color))
      .overlay {
        RoundedRectangle(cornerRadius: 22, style: .continuous)
          .strokeBorder(Color(uiColor: .separator), lineWidth: 1)
      }
      .aspectRatio(aspect, contentMode: .fit)
      .frame(height: 260)
      .accessibilityElement()
      .accessibilityLabel("The wallpaper, \(WallpaperColor.name(of: color) ?? "your color")")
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
