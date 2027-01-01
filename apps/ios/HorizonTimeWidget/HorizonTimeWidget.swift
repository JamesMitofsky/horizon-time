import HorizonTimeKit
import SwiftUI
import WidgetKit

@main
struct HorizonTimeWidgets: WidgetBundle {
  var body: some Widget {
    HorizonTimeWidget()
    HorizonWaveWidget()
  }
}

/// Horizon Time now, where the person is: over the site's sky on the Home
/// Screen, alone in StandBy, which takes every widget's background away, and
/// on the Lock Screen in the system's own tint, which is all a Lock Screen
/// widget is drawn in.
struct HorizonTimeWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "HorizonTime", provider: HorizonProvider()) { entry in
      HorizonTimeView(entry: entry)
    }
    .configurationDisplayName("Horizon Time")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge,
      .accessoryInline, .accessoryCircular, .accessoryRectangular,
    ])
  }
}

struct HorizonTimeView: View {
  let entry: HorizonEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryInline:
      InlineReading(entry: entry)
        .containerBackground(for: .widget) { Color.clear }
    case .accessoryCircular:
      CircularReading(entry: entry)
        .containerBackground(for: .widget) { Color.clear }
    case .accessoryRectangular:
      RectangularReading(entry: entry)
        .containerBackground(for: .widget) { Color.clear }
    default:
      SkyReading(entry: entry, family: family)
    }
  }
}

// MARK: - Home Screen

/// The reading over its sky: large, in the bottom corner, with its flipside
/// beneath in smaller type, and nothing else. The crossings' clock times are
/// the app's; here the sky says what the day is doing, and the two readings
/// are all the widget shows.
private struct SkyReading: View {
  let entry: HorizonEntry
  let family: WidgetFamily

  @Environment(\.widgetRenderingMode) private var renderingMode
  @Environment(\.showsWidgetContainerBackground) private var showsBackground

  /// Where the text sits, as fractions of the widget: the reading's lines,
  /// at `readingSize`, and the flipside's at `flipsideSize`, over the
  /// container's padding at the bottom, with some room above.
  private var textArea: CGRect {
    switch family {
    case .systemSmall: CGRect(x: 0, y: 0.3, width: 0.9, height: 0.7)
    case .systemMedium: CGRect(x: 0, y: 0.35, width: 0.85, height: 0.65)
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
    // Over the sky, the text its scheme calls for. Wherever the system takes
    // the sky away, the system's colours for what it draws instead: tinted,
    // in StandBy's night mode, and in StandBy by day, which is still full
    // colour but draws the widget straight onto black, where the ink a
    // daytime sky calls for would all but vanish.
    let colors =
      renderingMode == .fullColor && showsBackground
      ? TextColors(sky?.scheme ?? .light) : TextColors.system
    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: 0)
      content(colors)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
    .containerBackground(for: .widget) {
      SkyBackground(sky: sky, textArea: textArea)
    }
  }

  /// Whether the small family is being shown without its sky: StandBy, which
  /// takes every widget's background away and shows the tile at about twice
  /// its size, but lays it out at the family's own width first.
  private var isStandBy: Bool { family == .systemSmall && !showsBackground }

  private var readingSize: CGFloat {
    if isStandBy { return 26 }
    return family == .systemLarge ? 60 : 44
  }

  /// The flipside's, beneath: small against the reading, still read at a
  /// glance. In StandBy it matches the label, which is already half.
  private var flipsideSize: CGFloat { isStandBy ? readingSize / 2 : readingSize * 0.4 }

  @ViewBuilder private func content(_ colors: TextColors) -> some View {
    if let reading = entry.reading {
      VStack(alignment: .leading, spacing: 0) {
        if isStandBy {
          // One line, as the medium family has it, but with the label at
          // half the digits' size: that is what lets the line hold
          // `10:45 pastrise` at the family's width with the digits at
          // 26pt, which StandBy's scaling takes to about twice that.
          Text(
            "\(reading.count.foregroundStyle(colors.primary)) \(Text(reading.label.rawValue).font(.reading(size: readingSize / 2)).foregroundStyle(colors.label))"
          )
          .font(.reading(size: readingSize))
        } else if family == .systemSmall {
          // One line with the two-letter uppercase label beside the digits at
          // half size, matching StandBy while keeping the digits large.
          Text(
            "\(reading.count.foregroundStyle(colors.primary)) \(Text(reading.label.short).font(.reading(size: readingSize / 2)).foregroundStyle(colors.label))"
          )
          .font(.reading(size: readingSize))
        } else {
          Text(
            "\(reading.count.foregroundStyle(colors.primary)) \(Text(reading.label.rawValue).foregroundStyle(colors.label))"
          )
          .font(.reading(size: readingSize))
        }
        if let flipside = entry.flipside {
          Text("\(flipside.count) \(flipside.label.rawValue)")
            .font(.reading(size: flipsideSize))
            .foregroundStyle(colors.label)
            .padding(.top, 2)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .widgetAccentable()
      .accessibilityElement(children: .combine)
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

/// The text's colours over the sky, from the site's preview image: its
/// foreground for the reading, the site's thinned ink for the label beside
/// it, and a grey for a note in the reading's place, secondary but read at a
/// glance too.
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

/// `4:30 pastrise`, in the line above the clock.
private struct InlineReading: View {
  let entry: HorizonEntry

  var body: some View {
    if let reading = entry.reading {
      Label {
        Text("\(reading.count) \(reading.label.rawValue)")
      } icon: {
        Image(systemName: reading.crossingKind.symbol)
      }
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
          reading.count
            .font(.reading(size: 17))
            .widgetAccentable()
          Text(reading.label.rawValue)
            .font(.system(size: 9, weight: .semibold, design: .rounded))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.5)
      }
      .gaugeStyle(.accessoryCircularCapacity)
      .accessibilityElement(children: .combine)
    } else {
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: entry.place == nil ? "location.slash" : "sun.horizon")
          .font(.title3)
      }
    }
  }
}

/// Laid out as StandBy lays out the small family: the display with its label
/// beside it at half the size, the flipside beneath, and nothing else: no
/// crossing's clock time, which is the app's, and no bar through the phase,
/// which the circular family's ring is for. The label at half the digits'
/// size is what lets the family's width, about the small family's, hold
/// `10:45 pastrise` on one line with the digits at 26pt; at one size for
/// both, the line held only 22pt.
private struct RectangularReading: View {
  let entry: HorizonEntry

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      if let reading = entry.reading {
        VStack(alignment: .leading, spacing: 0) {
          Text(
            "\(reading.count) \(Text(reading.label.rawValue).font(.reading(size: 13)).foregroundStyle(.secondary))"
          )
          .font(.reading(size: 26))
          .widgetAccentable()
          if let flipside = entry.flipside {
            Text("\(flipside.count) \(flipside.label.rawValue)")
              .font(.reading(size: 13))
              .foregroundStyle(.secondary)
              .padding(.top, 2)
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .accessibilityElement(children: .combine)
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

// MARK: - Shared

extension Font {
  /// The reading's face, matching the app's rounded type.
  static func reading(size: CGFloat) -> Font {
    .system(size: size, weight: .bold, design: .rounded).monospacedDigit()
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
  /// The count, run by the system rather than by the timeline: `4:30`, or
  /// `42:17`, minutes and seconds, within an hour of the crossing. It follows
  /// the clock, not the entry it's drawn for, so it can't fall behind, and a
  /// preview of another moment shows the time now.
  var count: Text {
    // Longer than any count, so neither end of the range is ever reached but
    // the crossing.
    let reach: TimeInterval = 48 * 60 * 60
    switch direction {
    case .elapsed:
      return Text(
        .currentDate,
        format: .timer(
          countingUpIn: crossing..<crossing.addingTimeInterval(reach), maxFieldCount: 2))
    case .countdown:
      return Text(
        .currentDate,
        format: .timer(
          countingDownIn: crossing.addingTimeInterval(-reach)..<crossing, maxFieldCount: 2))
    }
  }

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

/// Midsummer in Lyon, from before dawn into the night, for every widget's
/// previews.
let previewCycle = SunCycle.on(
  CalendarDate(year: 2026, month: 6, day: 21), HorizonProvider.samplePlace)!

func previewEntry(_ date: Date, minutes: Double) -> HorizonEntry {
  HorizonEntry(date: date.addingTimeInterval(minutes * 60), place: HorizonProvider.samplePlace)
}

#Preview("Medium", as: .systemMedium) {
  HorizonTimeWidget()
} timeline: {
  previewEntry(previewCycle.sunrise, minutes: -15)
  previewEntry(previewCycle.sunset, minutes: 10)
  previewEntry(previewCycle.sunset, minutes: 180)
}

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
