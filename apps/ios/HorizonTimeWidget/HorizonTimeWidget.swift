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
          CountLine(time: reading, at: entry.date, size: readingSize) { count, size in
            Text(
              "\(count.foregroundStyle(colors.primary)) \(Text(reading.label.rawValue).font(.reading(size: size / 2)).foregroundStyle(colors.label))"
            )
          }
        } else if family == .systemSmall {
          // One line with the two-letter uppercase label beside the digits at
          // half size, matching StandBy while keeping the digits large.
          CountLine(time: reading, at: entry.date, size: readingSize) { count, size in
            Text(
              "\(count.foregroundStyle(colors.primary)) \(Text(reading.label.short).font(.reading(size: size / 2)).foregroundStyle(colors.label))"
            )
          }
        } else {
          CountLine(time: reading, at: entry.date, size: readingSize) { count, _ in
            Text(
              "\(count.foregroundStyle(colors.primary)) \(Text(reading.label.rawValue).foregroundStyle(colors.label))"
            )
          }
        }
        if let flipside = entry.flipside {
          CountLine(time: flipside, at: entry.date, size: flipsideSize) { count, _ in
            Text("\(count) \(flipside.label.rawValue)")
          }
          .foregroundStyle(colors.label)
          .padding(.top, 2)
        }
      }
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
        Text("\(reading.inlineCount(at: entry.date)) \(reading.label.rawValue)")
      } icon: {
        Image(systemName: reading.crossingKind.symbol)
      }
      .accessibilityLabel(reading.spokenCount)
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
          CountLine(time: reading, at: entry.date, size: 17) { count, _ in count }
            .widgetAccentable()
          Text(reading.label.rawValue)
            .font(.system(size: 9, weight: .semibold, design: .rounded))
            .lineLimit(1)
            .minimumScaleFactor(0.5)
        }
      }
      .gaugeStyle(.accessoryCircularCapacity)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(reading.spokenCount)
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
          CountLine(time: reading, at: entry.date, size: 26) { count, size in
            Text(
              "\(count) \(Text(reading.label.rawValue).font(.reading(size: size / 2)).foregroundStyle(.secondary))"
            )
          }
          .widgetAccentable()
          if let flipside = entry.flipside {
            CountLine(time: flipside, at: entry.date, size: 13) { count, _ in
              Text("\(count) \(flipside.label.rawValue)")
            }
            .foregroundStyle(.secondary)
            .padding(.top, 2)
          }
        }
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

/// A line of text that opens with a running count, at `size` or the largest
/// below it that fits. A long count down opens with a minus sign, which is moved
/// out past the leading edge and clipped. `minimumScaleFactor` would shrink the
/// sign by an amount nothing here could know, so the sizes are tried in turn.
private struct CountLine: View {
  let time: HorizonTime
  let date: Date
  let size: CGFloat
  /// The line, given its count and the size it's drawn at.
  let text: (Text, CGFloat) -> Text

  init(
    time: HorizonTime, at date: Date, size: CGFloat, text: @escaping (Text, CGFloat) -> Text
  ) {
    self.time = time
    self.date = date
    self.size = size
    self.text = text
  }

  /// The counts' figures and sign, whatever the person's language, as the
  /// app's readings are, and so that the sign is the one measured here.
  nonisolated static let locale = Locale(identifier: "en_US_POSIX")

  private static let scales: [CGFloat] = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5]

  var body: some View {
    ViewThatFits(in: .horizontal) {
      ForEach(Self.scales, id: \.self) { scale in
        let size = self.size * scale
        text(time.stillCount(at: date), size)
          .hidden()
          .overlay(alignment: .leading) { text(time.count(at: date), size) }
          // At once, not faded, as the widget moves from one entry to the next.
          .contentTransition(.identity)
          .font(.reading(size: size))
          .lineLimit(1)
          // Or a gauge shrinks it to fit as it stands when the timeline is
          // made, which can be a digit longer than when the entry is shown.
          .minimumScaleFactor(1)
          .padding(.leading, time.isSigned(at: date) ? -Self.signWidth(size: size) : 0)
          .clipped()
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(time.spokenCount)
  }

  /// How far a minus sign moves the figure after it, in `Font.reading`.
  private static func signWidth(size: CGFloat) -> CGFloat {
    let system = UIFont.monospacedDigitSystemFont(ofSize: size, weight: .bold)
    let font = system.fontDescriptor.withDesign(.rounded).map { UIFont(descriptor: $0, size: size) }
    func width(_ text: String) -> CGFloat {
      (text as NSString).size(withAttributes: [.font: font ?? system]).width
    }
    return width("-0") - width("0")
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
  /// `42:17`, minutes and seconds, within an hour of the crossing at `date`.
  /// It follows the clock, not the entry it's drawn for, so it can't fall
  /// behind, and a preview of another moment shows the time now.
  ///
  /// Only the system's own formats can be used: one of the app's stops the
  /// whole widget from drawing. Its timer always shows seconds, so the longer
  /// count is a duration, which before the crossing is less than zero:
  /// `-4:30`. `CountLine` takes the sign away.
  func count(at date: Date) -> Text {
    isWithinHour(at: date)
      ? timer(showsHours: false)
      : Text(.durationOffset(to: crossing), format: Self.hoursAndMinutes)
  }

  /// The count as it stands at `date`, standing still: as wide as the running
  /// one, whose own width SwiftUI can't say.
  func stillCount(at date: Date) -> Text {
    let sinceCrossing = Duration.seconds(date.timeIntervalSince(crossing))
    guard isWithinHour(at: date) else {
      return Text(Self.hoursAndMinutes.format(sinceCrossing))
    }
    let minutesAndSeconds = Duration.TimeFormatStyle(
      pattern: .minuteSecond, locale: CountLine.locale)
    return Text(minutesAndSeconds.format(max(sinceCrossing, .zero - sinceCrossing)))
  }

  /// Whether the count opens with a minus sign.
  func isSigned(at date: Date) -> Bool {
    direction == .countdown && !isWithinHour(at: date)
  }

  /// The count for the line above the Lock Screen's clock, which takes text
  /// alone, so a sign can't be hidden: a longer count down is the timer, with
  /// its seconds, `4:30:12`.
  func inlineCount(at date: Date) -> Text {
    isSigned(at: date) ? timer(showsHours: true) : count(at: date)
  }

  private static let hoursAndMinutes = Duration.TimeFormatStyle(
    pattern: .hourMinute(padHourToLength: 1, roundSeconds: .towardZero),
    locale: CountLine.locale)

  /// The one format with seconds that still shows its minutes on a dimmed
  /// Always-On display, `42:--`, where the others lose every figure or are
  /// spelled out in words too long for their line.
  private func timer(showsHours: Bool) -> Text {
    // Longer than any count, so neither end of the range is ever reached but
    // the crossing.
    let reach: TimeInterval = 48 * 60 * 60
    switch direction {
    case .elapsed:
      return Text(
        timerInterval: crossing...crossing.addingTimeInterval(reach), countsDown: false,
        showsHours: showsHours)
    case .countdown:
      return Text(
        timerInterval: crossing.addingTimeInterval(-reach)...crossing, countsDown: true,
        showsHours: showsHours)
    }
  }

  private func isWithinHour(at date: Date) -> Bool {
    abs(date.timeIntervalSince(crossing)) < 60 * 60
  }

  /// `spoken`, run by the system as the count is.
  var spokenCount: Text {
    let count = Text(
      .currentDate,
      format: .offset(
        to: crossing, allowedFields: [.hour, .minute], maxFieldCount: 2, sign: .never))
    switch direction {
    case .elapsed: return Text("\(count) past \(crossingKind.rawValue)")
    case .countdown: return Text("\(count) until \(crossingKind.rawValue)")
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
