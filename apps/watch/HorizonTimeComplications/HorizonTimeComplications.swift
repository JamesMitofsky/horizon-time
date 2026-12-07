import HorizonTimeKit
import SwiftUI
import WidgetKit

@main
struct HorizonTimeComplications: WidgetBundle {
  var body: some Widget {
    HorizonTimeComplication()
  }
}

/// Horizon Time on the system's own faces, which is where a watch face of
/// one's own has to live on Apple Watch: Modular, Modular Duo, Modular Ultra
/// and Infograph take the larger families, every face with complications a
/// smaller one. The rectangular family is also the app's card in the Smart
/// Stack, where it sits over the site's sky.
struct HorizonTimeComplication: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "HorizonTime", provider: ComplicationProvider()) { moment in
      ComplicationView(moment: moment)
    }
    .configurationDisplayName("Horizon Time")
    .description("The time since or until sunrise or sunset where you are.")
    .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
  }
}

extension Moment: TimelineEntry {}

struct ComplicationProvider: TimelineProvider {
  /// How far ahead each timeline runs. Its entries cost nothing to keep, but
  /// each new timeline counts against the complication's daily budget, and
  /// is its chance to pick up a place the app has saved since.
  private static let span: TimeInterval = 2 * 60 * 60

  /// How often the sky is redrawn where the reading holds still, because
  /// the sun doesn't cross the horizon there.
  private static let skyStep: TimeInterval = 5 * 60

  /// How soon a complication with no place looks again. The app also
  /// reloads it as soon as it finds one.
  private static let placeRetry: TimeInterval = 60 * 60

  /// The place the watch app last found. A watchOS widget can't take a fix
  /// of its own (see `LocationModel`), so this is all it has.
  private static var savedPlace: HorizonCoordinates? {
    HorizonCoordinates.saved(in: .horizonShared)
  }

  func placeholder(in context: Context) -> Moment {
    Moment(date: .now, place: Self.savedPlace ?? Moment.samplePlace)
  }

  func getSnapshot(in context: Context, completion: @escaping (Moment) -> Void) {
    completion(Moment(date: .now, place: Self.savedPlace ?? (context.isPreview ? Moment.samplePlace : nil)))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<Moment>) -> Void) {
    completion(Self.timeline(from: .now, place: Self.savedPlace))
  }

  /// An entry at every instant either reading changes, which is its own
  /// minute tick, not the clock's: counted from or to the crossing it names,
  /// and the flipside's from or to the other one.
  static func timeline(from start: Date, place: HorizonCoordinates?) -> Timeline<Moment> {
    // Without a place nothing moves, until the complication looks for a
    // place again.
    let end = start.addingTimeInterval(place == nil ? placeRetry : span)
    var entries: [Moment] = []
    var date = start
    while date < end {
      let moment = Moment(date: date, place: place)
      entries.append(moment)
      date = place == nil ? end : (moment.changesAt ?? date.addingTimeInterval(skyStep))
    }
    return Timeline(entries: entries, policy: place == nil ? .after(end) : .atEnd)
  }
}

struct ComplicationView: View {
  let moment: Moment
  @Environment(\.widgetFamily) private var family

  var body: some View {
    // Rounded throughout, as the iOS widget is: the labels, notes and
    // inline line take the system's styles, which this rounds too.
    familyView.fontDesign(.rounded)
  }

  @ViewBuilder private var familyView: some View {
    switch family {
    case .accessoryCircular:
      CircularReading(moment: moment)
        .containerBackground(for: .widget) { Color.clear }
    case .accessoryCorner:
      CornerReading(moment: moment)
        .containerBackground(for: .widget) { Color.clear }
    case .accessoryRectangular:
      RectangularReading(moment: moment)
    default:
      InlineReading(moment: moment)
        .containerBackground(for: .widget) { Color.clear }
    }
  }
}

// MARK: - Families

/// `4:30 pastrise`, in a face's line of text.
private struct InlineReading: View {
  let moment: Moment

  var body: some View {
    if let reading = moment.reading {
      Label(reading.text, systemImage: reading.crossingKind.symbol)
        .accessibilityLabel(reading.spoken)
    } else if moment.place != nil {
      Label("No sunrise or sunset now", systemImage: "sun.horizon")
    } else {
      Label("Open Horizon Time", systemImage: "location.slash")
    }
  }
}

/// The reading inside a ring that fills through the daytime or nighttime,
/// as the face's ring does. On Infograph's top circle the flipside follows
/// the bezel above it.
private struct CircularReading: View {
  let moment: Moment

  var body: some View {
    if let reading = moment.reading {
      Gauge(value: moment.phase?.progress(at: moment.date) ?? 0) {
        Text(reading.label.rawValue)
      } currentValueLabel: {
        VStack(spacing: 0) {
          Text(reading.display)
            .font(.reading(size: 17))
            .widgetAccentable()
          Text(reading.label.rawValue)
            .font(.system(size: 9, weight: .semibold, design: .rounded))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.5)
      }
      .gaugeStyle(.accessoryCircularCapacity)
      .widgetLabel {
        if let flipside = moment.flipside { Text(flipside.text) }
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(moment.spoken ?? reading.spoken)
    } else {
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: moment.place == nil ? "location.slash" : "sun.horizon")
          .font(.title3)
      }
    }
  }
}

/// The digits in the corner, with the label curving along the bezel beside
/// them.
private struct CornerReading: View {
  let moment: Moment

  var body: some View {
    if let reading = moment.reading {
      Text(reading.display)
        .font(.reading(size: 20))
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .widgetAccentable()
        .widgetLabel {
          Text(reading.label.rawValue)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(reading.spoken)
    } else {
      Image(systemName: moment.place == nil ? "location.slash" : "sun.horizon")
        .font(.title3)
        .widgetAccentable()
        .widgetLabel {
          Text("Horizon Time")
        }
    }
  }
}

/// The display with its label beside it at half the size and the flipside
/// beneath, as the iOS Lock Screen's rectangle has it. On a face the system
/// tints it; in the Smart Stack it sits over the sky, in the sky's ink.
private struct RectangularReading: View {
  let moment: Moment

  @Environment(\.widgetRenderingMode) private var renderingMode
  @Environment(\.showsWidgetContainerBackground) private var showsBackground

  /// Where the text sits, as fractions of the card: no stars there.
  private static let textArea = CGRect(x: 0, y: 0.1, width: 0.8, height: 0.8)

  private var sky: Sky? {
    moment.place.map { Sky.at(moment.date, $0, focus: SkyPoint(x: 0.3, y: 0.5)) }
  }

  var body: some View {
    let sky = self.sky
    let colors =
      renderingMode == .fullColor && showsBackground
      ? TextColors(sky?.scheme ?? .dark) : TextColors.system
    content(colors)
      .frame(maxWidth: .infinity, alignment: .leading)
      .containerBackground(for: .widget) {
        if let sky {
          SkyBackground(sky: sky, textArea: Self.textArea)
        } else {
          Color.black
        }
      }
  }

  @ViewBuilder private func content(_ colors: TextColors) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      if let reading = moment.reading {
        VStack(alignment: .leading, spacing: 0) {
          Text(
            "\(Text(reading.display).foregroundStyle(colors.primary)) \(Text(reading.label.rawValue).font(.reading(size: 13)).foregroundStyle(colors.label))"
          )
          .font(.reading(size: 26))
          .widgetAccentable()
          if let flipside = moment.flipside {
            Text(flipside.text)
              .font(.reading(size: 13))
              .foregroundStyle(colors.label)
              .padding(.top, 2)
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(moment.spoken ?? reading.spoken)
      } else if moment.place != nil {
        Text("Horizon Time")
          .font(.headline)
          .foregroundStyle(colors.primary)
          .widgetAccentable()
        Text("The sun doesn’t cross the horizon here now.")
          .font(.caption)
          .foregroundStyle(colors.secondary)
      } else {
        Text("Horizon Time")
          .font(.headline)
          .foregroundStyle(colors.primary)
          .widgetAccentable()
        Text("Open the app to find your sunrise.")
          .font(.caption)
          .foregroundStyle(colors.secondary)
      }
    }
  }
}

// MARK: - Previews

private let previewCycle = SunCycle.on(CalendarDate(year: 2026, month: 6, day: 21), Moment.samplePlace)!

private func previewMoment(_ date: Date, minutes: Double) -> Moment {
  Moment(date: date.addingTimeInterval(minutes * 60), place: Moment.samplePlace)
}

#Preview("Rectangular", as: .accessoryRectangular) {
  HorizonTimeComplication()
} timeline: {
  previewMoment(previewCycle.sunrise, minutes: 150)
  previewMoment(previewCycle.sunset, minutes: 20)
  Moment(date: .now, place: nil)
}

#Preview("Circular", as: .accessoryCircular) {
  HorizonTimeComplication()
} timeline: {
  previewMoment(previewCycle.sunset, minutes: 90)
}

#Preview("Corner", as: .accessoryCorner) {
  HorizonTimeComplication()
} timeline: {
  previewMoment(previewCycle.sunrise, minutes: 45)
}

#Preview("Inline", as: .accessoryInline) {
  HorizonTimeComplication()
} timeline: {
  previewMoment(previewCycle.sunrise, minutes: 300)
}
