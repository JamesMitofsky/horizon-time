import HorizonTimeKit
import SwiftUI
import WidgetKit

/// The sun's cycle as a wave through the horizon, with a dot where now is:
/// a crest for the middle of the day, a trough for the middle of the night,
/// and a mark on the horizon at the crossing Horizon Time counts from or to.
/// Made for StandBy, so it's drawn on black, as StandBy shows it.
struct HorizonWaveWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "HorizonTimeWave", provider: HorizonProvider()) { entry in
      HorizonWaveView(entry: entry)
    }
    .configurationDisplayName("Horizon Wave")
    .description("Day and night as a wave through the horizon, with a dot for now. Made for StandBy.")
    // The only size StandBy shows.
    .supportedFamilies([.systemSmall])
    // The wave runs off both sides, as a horizon does.
    .contentMarginsDisabled()
  }
}

/// One cycle of a sine, with the crossing the reading names in the middle:
/// a sunset with the day to its left and the night to its right, or a
/// sunrise the other way round. Each half of the sun's cycle takes half the
/// width, whatever its length, so the crests fall at the middle of the day
/// and of the night, exactly where the reading turns from counting up from
/// one crossing to counting down to the next. That's where the wave turns
/// over to centre the next crossing, and the dot, which never strays more
/// than a quarter of the width from the middle, steps from one crest to the
/// other.
private struct Wave {
  /// The crossing in the middle.
  let crossing: HorizonCrossing
  /// Where now is, as a fraction of the width: 0.25–0.75.
  let now: Double

  init(_ phase: SunPhase, at date: Date) {
    let progress = phase.progress(at: date)
    // The nearer crossing, as the reading names it: a tie goes to the one
    // just passed.
    if progress <= 0.5 {
      crossing = phase.startCrossing
      now = 0.5 + progress / 2
    } else {
      crossing = phase.endCrossing
      now = 0.5 - (1 - progress) / 2
    }
  }

  /// The wave's height either side of the horizon, as a fraction of the
  /// widget's.
  static let amplitude = 0.28

  /// The point on the wave at `x`, a fraction of the width, in `rect`.
  func point(at x: Double, in rect: CGRect) -> CGPoint {
    let height = sin(2 * .pi * x) * (crossing == .sunset ? 1 : -1)
    return CGPoint(
      x: rect.minX + x * rect.width,
      y: rect.minY + rect.height * (0.5 - Self.amplitude * height))
  }
}

private struct WaveLine: Shape {
  let wave: Wave

  /// Enough straight steps that none shows as a corner at StandBy's size.
  private static let steps = 120

  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: wave.point(at: 0, in: rect))
    for step in 1...Self.steps {
      path.addLine(to: wave.point(at: Double(step) / Double(Self.steps), in: rect))
    }
    return path
  }
}

private struct HorizonWaveView: View {
  let entry: HorizonEntry

  @Environment(\.widgetRenderingMode) private var renderingMode

  var body: some View {
    let colors = WaveColors(renderingMode)
    Group {
      if let phase = entry.phase {
        drawing(Wave(phase, at: entry.date), colors)
          .accessibilityElement()
          .accessibilityLabel(entry.reading?.spoken ?? "Horizon Time")
      } else {
        message(colors)
          .padding()
      }
    }
    .containerBackground(Color.black, for: .widget)
  }

  private func drawing(_ wave: Wave, _ colors: WaveColors) -> some View {
    GeometryReader { geometry in
      let rect = CGRect(origin: .zero, size: geometry.size)
      ZStack {
        WaveLine(wave: wave)
          .stroke(colors.line, style: StrokeStyle(lineWidth: 2, lineCap: .round))
        Capsule()
          .fill(colors.horizon)
          .frame(width: 16, height: 1.5)
          .position(wave.point(at: 0.5, in: rect))
        Circle()
          .fill(colors.dot)
          .shadow(color: colors.dot.opacity(0.6), radius: 3)
          .frame(width: 10, height: 10)
          .position(wave.point(at: wave.now, in: rect))
          .widgetAccentable()
      }
    }
  }

  private func message(_ colors: WaveColors) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      if entry.place == nil {
        Text("Horizon Time")
          .font(.reading(size: 24))
          .foregroundStyle(colors.horizon)
        Text("Open Horizon Time & Calendar to find your sunrise.")
          .font(.caption.weight(.bold))
          .foregroundStyle(colors.line)
      } else {
        Text("The sun doesn’t cross the horizon here now.")
          .font(.caption.weight(.bold))
          .foregroundStyle(colors.line)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
  }
}

/// The sketch's colours, in full colour: a grey line, a paler mark on the
/// horizon and a teal dot. Elsewhere, StandBy's night mode above all, the
/// system draws everything in one tint by its brightness, where the teal
/// would sink below the grey, so there the dot is the brightest thing and
/// the line steps back.
private struct WaveColors {
  let line: Color
  let horizon: Color
  let dot: Color

  init(_ mode: WidgetRenderingMode) {
    if mode == .fullColor {
      line = Color(white: 0.78)
      horizon = Color(white: 0.9)
      dot = Color(.sRGB, red: 0.24, green: 0.55, blue: 0.56)
    } else {
      line = Color(white: 1, opacity: 0.5)
      horizon = Color(white: 1, opacity: 0.8)
      dot = .white
    }
  }
}

// MARK: - Previews

#Preview("Wave", as: .systemSmall) {
  HorizonWaveWidget()
} timeline: {
  // The sketch it's drawn from: just before sunset.
  previewEntry(previewCycle.sunset, minutes: -40)
  previewEntry(previewCycle.sunrise, minutes: 90)
  previewEntry(previewCycle.sunset, minutes: 200)
  previewEntry(previewCycle.nextSunrise, minutes: -30)
  HorizonEntry(date: .now, place: nil)
}
