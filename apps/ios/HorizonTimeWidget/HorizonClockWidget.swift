import HorizonTimeKit
import SwiftUI
import WidgetKit

/// Horizon Time and the clock's time, and nothing else: the reading in large
/// type, its label beneath at half the size, its flipside beneath that at a
/// third, then the time. It's made for
/// StandBy, which draws it straight onto black and, in a dark room, in red,
/// so it has no sky to lose there; on the Home Screen it sits on the
/// system's plain background.
struct HorizonClockWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(
      kind: "HorizonTimeClock", provider: HorizonProvider(tracksClock: true)
    ) { entry in
      HorizonClockView(entry: entry)
    }
    .configurationDisplayName("Horizon Time & Clock")
    .description("Horizon Time in large type, with the time on the clock beneath it. Made for StandBy.")
    // The only size StandBy shows.
    .supportedFamilies([.systemSmall])
  }
}

private struct HorizonClockView: View {
  let entry: HorizonEntry

  /// Large enough to read across a room, small enough that the reading, its
  /// label, its flipside and the time fit a small widget's height inside the
  /// Home Screen's margins. A wide reading like `10:45` scales down to fit
  /// across.
  private static let readingSize: CGFloat = 46

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      reading
      // Right to the minute, since the timeline has an entry on each of the
      // clock's as well as the reading's.
      Text(entry.date, style: .time)
        .font(.system(size: 20, weight: .bold))
        .monospacedDigit()
        .foregroundStyle(.secondary)
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .padding(.top, 4)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    // The system's colours throughout, which it sets for whatever it draws
    // behind them: this background, StandBy's black, or StandBy's red.
    .containerBackground(.background, for: .widget)
  }

  @ViewBuilder private var reading: some View {
    if let reading = entry.reading {
      VStack(alignment: .leading, spacing: 0) {
        Text(reading.display)
          .font(.reading(size: Self.readingSize))
        Text(reading.label.rawValue)
          .font(.reading(size: Self.readingSize / 2))
          .foregroundStyle(.secondary)
        if let flipside = entry.flipside {
          Text(flipside.text)
            .font(.reading(size: Self.readingSize / 3))
            .foregroundStyle(.secondary)
            .padding(.top, 2)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .widgetAccentable()
      .accessibilityElement(children: .combine)
      .accessibilityLabel(entry.spoken ?? reading.spoken)
    } else if entry.place != nil {
      Text("—")
        .font(.reading(size: Self.readingSize))
      Text("The sun doesn’t cross the horizon here now.")
        .font(.caption.weight(.bold))
        .foregroundStyle(.secondary)
    } else {
      Text("Horizon Time")
        .font(.reading(size: 24))
      Text("Open Horizon Time & Calendar to find your sunrise.")
        .font(.caption.weight(.bold))
        .foregroundStyle(.secondary)
        .padding(.top, 4)
    }
  }
}

// MARK: - Previews

#Preview("Clock", as: .systemSmall) {
  HorizonClockWidget()
} timeline: {
  previewEntry(previewCycle.sunrise, minutes: 10)
  previewEntry(previewCycle.sunrise, minutes: 300)
  previewEntry(previewCycle.sunset, minutes: -20)
  previewEntry(previewCycle.sunset, minutes: 180)
  HorizonEntry(date: .now, place: nil)
}
