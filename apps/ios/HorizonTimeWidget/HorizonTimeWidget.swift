import HorizonTimeKit
import SwiftUI
import WidgetKit

@main
struct HorizonTimeWidgets: WidgetBundle {
  var body: some Widget {
    HorizonTimeWidget()
  }
}

/// Horizon Time now, where the person is: over the site's sky on the Home
/// Screen, in StandBy and on the Mac's desktop, and on the Lock Screen in
/// the system's own tint, which is all a Lock Screen widget is drawn in.
struct HorizonTimeWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "HorizonTime", provider: HorizonProvider()) { entry in
      HorizonTimeView(entry: entry)
    }
    .configurationDisplayName("Horizon Time")
    .description("The time since or until sunrise or sunset where you are, over the sky as it stands.")
    .supportedFamilies(Self.families)
  }

  /// The extra large size is the iPad's and the Mac's; an iPhone doesn't
  /// offer it. The Mac has no Lock Screen to offer the accessory sizes on.
  private static var families: [WidgetFamily] {
    #if os(iOS)
      return [
        .systemSmall, .systemMedium, .systemLarge, .systemExtraLarge,
        .accessoryInline, .accessoryCircular, .accessoryRectangular,
      ]
    #else
      return [.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge]
    #endif
  }
}

struct HorizonTimeView: View {
  let entry: HorizonEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    #if os(iOS)
      case .accessoryInline:
        InlineReading(entry: entry)
          .containerBackground(for: .widget) { Color.clear }
      case .accessoryCircular:
        CircularReading(entry: entry)
          .containerBackground(for: .widget) { Color.clear }
      case .accessoryRectangular:
        RectangularReading(entry: entry)
          .containerBackground(for: .widget) { Color.clear }
    #endif
    default:
      SkyReading(entry: entry, family: family)
    }
  }
}

// MARK: - Home Screen

/// The reading over its sky: large, in the bottom corner, with the day's or
/// night's crossings beneath it.
private struct SkyReading: View {
  let entry: HorizonEntry
  let family: WidgetFamily

  @Environment(\.widgetRenderingMode) private var renderingMode

  /// Where the text sits, as fractions of the widget.
  private var textArea: CGRect {
    switch family {
    case .systemSmall: CGRect(x: 0, y: 0.4, width: 0.9, height: 0.6)
    case .systemMedium: CGRect(x: 0, y: 0.35, width: 0.85, height: 0.65)
    // As tall as the large size and twice as wide, so the same reading
    // takes the same share of its height and less of its width.
    case .systemExtraLarge: CGRect(x: 0, y: 0.6, width: 0.6, height: 0.4)
    default: CGRect(x: 0, y: 0.6, width: 0.85, height: 0.4)
    }
  }

  /// The sky's colour behind the reading, which runs from the leading edge,
  /// sets the text's scheme, as the site's preview image reads it.
  private var sky: Sky? {
    entry.place.map { Sky.at(entry.date, $0, focus: SkyPoint(x: 0.3, y: textArea.midY)) }
  }

  var body: some View {
    let sky = self.sky
    // Full colour draws the sky, and the text its scheme calls for. Tinted
    // and in StandBy's night mode, the system takes the sky away and colours
    // the text itself.
    let colors =
      renderingMode == .fullColor ? TextColors(sky?.scheme ?? .light) : TextColors.system
    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: 0)
      content(colors)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
    .containerBackground(for: .widget) {
      SkyBackground(sky: sky, textArea: textArea)
    }
  }

  private var readingSize: CGFloat {
    family == .systemLarge || family == .systemExtraLarge ? 60 : 44
  }

  @ViewBuilder private func content(_ colors: TextColors) -> some View {
    if let reading = entry.reading {
      VStack(alignment: .leading, spacing: 0) {
        if family == .systemSmall {
          // Two lines, since a small widget can't hold `10:45 pastrise`
          // in one at a size that reads at a glance.
          Text(reading.display)
            .font(.reading(size: readingSize))
            .foregroundStyle(colors.primary)
          Text(reading.label.rawValue)
            .font(.reading(size: readingSize / 2))
            .foregroundStyle(colors.label)
        } else {
          Text(
            "\(Text(reading.display).foregroundStyle(colors.primary)) \(Text(reading.label.rawValue).foregroundStyle(colors.label))"
          )
          .font(.reading(size: readingSize))
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .widgetAccentable()
      .accessibilityElement(children: .combine)
      .accessibilityLabel(reading.spoken)

      if let phase = entry.phase {
        HStack(spacing: 14) {
          // A small widget names only the crossing ahead.
          if family != .systemSmall {
            CrossingTime(crossing: phase.startCrossing, at: phase.start)
          }
          CrossingTime(crossing: phase.endCrossing, at: phase.end)
        }
        .foregroundStyle(colors.secondary)
        .padding(.top, 8)
      }
    } else if entry.place != nil {
      Text("—")
        .font(.reading(size: readingSize))
        .foregroundStyle(colors.primary)
      Text("The sun doesn’t cross the horizon here now.")
        .font(.caption.weight(.bold))
        .foregroundStyle(colors.secondary)
        .padding(.top, 4)
    } else {
      Text("Horizon Time")
        .font(.reading(size: 24))
        .foregroundStyle(colors.primary)
      Text("Open Horizon Time & Calendar to find your sunrise.")
        .font(.caption.weight(.bold))
        .foregroundStyle(colors.secondary)
        .padding(.top, 4)
    }
  }
}

/// A crossing and its clock time, e.g. `☀︎ 7:52 PM`.
private struct CrossingTime: View {
  let crossing: HorizonCrossing
  let at: Date

  var body: some View {
    Label {
      Text(at, style: .time)
    } icon: {
      Image(systemName: crossing.symbol)
    }
    .font(.footnote.weight(.bold))
    .monospacedDigit()
    .lineLimit(1)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("\(crossing.rawValue) \(Text(at, style: .time))"))
  }
}

/// The text's colours over the sky, from the site's preview image: its
/// foreground for the reading, the site's thinned ink for the label beside
/// it, and a grey for the crossings, secondary but read at a glance too.
private struct TextColors {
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

  static let system = TextColors(primary: .primary, label: .secondary, secondary: .secondary)
}

// MARK: - Lock Screen

#if os(iOS)

/// `4:30 pastrise`, in the line above the clock.
private struct InlineReading: View {
  let entry: HorizonEntry

  var body: some View {
    if let reading = entry.reading {
      Label(reading.text, systemImage: reading.crossingKind.symbol)
        .accessibilityLabel(reading.spoken)
    } else if entry.place != nil {
      Label("No sunrise or sunset now", systemImage: "sun.horizon")
    } else {
      Label("Open Horizon Time", systemImage: "location.slash")
    }
  }
}

/// The reading inside a ring that fills through the daytime or nighttime.
private struct CircularReading: View {
  let entry: HorizonEntry

  var body: some View {
    if let reading = entry.reading {
      Gauge(value: entry.phase?.progress(at: entry.date) ?? 0) {
        Text(reading.label.rawValue)
      } currentValueLabel: {
        VStack(spacing: 0) {
          Text(reading.display)
            .font(.reading(size: 17))
            .widgetAccentable()
          Text(reading.label.rawValue)
            .font(.system(size: 9, weight: .semibold))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.5)
      }
      .gaugeStyle(.accessoryCircularCapacity)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(reading.spoken)
    } else {
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: entry.place == nil ? "location.slash" : "sun.horizon")
          .font(.title3)
      }
    }
  }
}

/// The reading, the crossing ahead, and how far through to it.
private struct RectangularReading: View {
  let entry: HorizonEntry

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      if let reading = entry.reading {
        Text(reading.text)
          .font(.reading(size: 22))
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .widgetAccentable()
          .accessibilityLabel(reading.spoken)
        if let phase = entry.phase {
          CrossingTime(crossing: phase.endCrossing, at: phase.end)
          ProgressView(value: phase.progress(at: entry.date))
            .accessibilityHidden(true)
        }
      } else if entry.place != nil {
        Text("Horizon Time")
          .font(.headline)
          .widgetAccentable()
        Text("The sun doesn’t cross the horizon here now.")
          .font(.caption)
      } else {
        Text("Horizon Time")
          .font(.headline)
          .widgetAccentable()
        Text("Open the app to find your sunrise.")
          .font(.caption)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

#endif

// MARK: - Shared

extension Font {
  /// The reading's face. The site sets it in Bitter, a slab serif; the
  /// system's serif is the nearest the widget has without bundling a font.
  static func reading(size: CGFloat) -> Font {
    .system(size: size, weight: .semibold, design: .serif).monospacedDigit()
  }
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

// MARK: - Previews

/// Midsummer in Lyon, from before dawn into the night.
private let previewCycle = SunCycle.on(
  CalendarDate(year: 2026, month: 6, day: 21), HorizonProvider.samplePlace)!

private func previewEntry(_ date: Date, minutes: Double) -> HorizonEntry {
  HorizonEntry(date: date.addingTimeInterval(minutes * 60), place: HorizonProvider.samplePlace)
}

#Preview("Small", as: .systemSmall) {
  HorizonTimeWidget()
} timeline: {
  previewEntry(previewCycle.sunrise, minutes: -40)
  previewEntry(previewCycle.sunrise, minutes: 10)
  previewEntry(previewCycle.sunrise, minutes: 300)
  previewEntry(previewCycle.sunset, minutes: -20)
  previewEntry(previewCycle.sunset, minutes: 25)
  previewEntry(previewCycle.sunset, minutes: 180)
  HorizonEntry(date: .now, place: nil)
}

#Preview("Medium", as: .systemMedium) {
  HorizonTimeWidget()
} timeline: {
  previewEntry(previewCycle.sunrise, minutes: -15)
  previewEntry(previewCycle.sunset, minutes: 10)
  previewEntry(previewCycle.sunset, minutes: 180)
}

#if os(iOS)

#Preview("Lock Screen", as: .accessoryRectangular) {
  HorizonTimeWidget()
} timeline: {
  previewEntry(previewCycle.sunrise, minutes: 150)
}

#Preview("Lock Screen Circle", as: .accessoryCircular) {
  HorizonTimeWidget()
} timeline: {
  previewEntry(previewCycle.sunset, minutes: 90)
}

#endif
