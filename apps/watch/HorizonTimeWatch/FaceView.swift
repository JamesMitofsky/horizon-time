import HorizonTimeKit
import SwiftUI

/// The app is the face: Apple doesn't let anyone else make one, so this is
/// as near as a watch app gets. It shows the reading over the site's sky,
/// as the Garmin face does, with the ring round the screen's edge filling
/// through the daytime or nighttime. The system draws the clock's time in
/// the corner, as it does over every app, so the face leaves it out.
struct FaceView: View {
  @Environment(LocationModel.self) private var location
  @Environment(\.isLuminanceReduced) private var isLuminanceReduced

  var body: some View {
    Group {
      if let place = location.coordinates {
        TimelineView(FaceSchedule(place: place)) { context in
          Face(moment: Moment(date: context.date, place: place), isDimmed: isLuminanceReduced)
        }
      } else {
        PlaceNeeded(access: location.access)
      }
    }
    .onAppear { location.requestAccess() }
  }
}

/// A redraw at each instant either reading changes, which is its own minute
/// tick, not the clock's, and every few minutes for the sky where the sun
/// doesn't cross the horizon. Always On redraws at most once a minute
/// whatever the schedule asks, so there a reading can be up to a minute late.
struct FaceSchedule: TimelineSchedule {
  let place: HorizonCoordinates

  private static let skyStep: TimeInterval = 5 * 60

  func entries(from startDate: Date, mode: TimelineScheduleMode) -> UnfoldFirstSequence<Date> {
    sequence(first: startDate) { date in
      let next = Moment(date: date, place: place).changesAt ?? date.addingTimeInterval(Self.skyStep)
      // Always forward, so a reading that changes exactly now can't stall
      // the schedule.
      return max(next, date.addingTimeInterval(1))
    }
  }
}

/// One frame of the face.
struct Face: View {
  let moment: Moment
  /// Always On: the wrist is down, so the screen dims and the sky goes,
  /// leaving the readings and the ring in grey on black.
  let isDimmed: Bool

  /// Where the text sits, as fractions of the screen: the sky leaves its
  /// stars out of it, and reads its scheme from behind it.
  private static let textArea = CGRect(x: 0.08, y: 0.26, width: 0.84, height: 0.5)

  var body: some View {
    let sky: Sky? =
      isDimmed
      ? nil
      : moment.place.map {
        Sky.at(moment.date, $0, focus: SkyPoint(x: 0.5, y: Self.textArea.midY))
      }
    let colors = sky.map { TextColors($0.scheme) } ?? .dimmed
    GeometryReader { geometry in
      let width = geometry.size.width
      ZStack {
        if let sky {
          SkyBackground(sky: sky, textArea: Self.textArea)
        } else {
          Color.black
        }
        if let phase = moment.phase {
          PhaseRing(progress: phase.progress(at: moment.date), color: ringColor(phase))
        }
        readings(colors, width: width)
          .padding(.horizontal, width * 0.1)
      }
    }
    .ignoresSafeArea()
  }

  /// Black from sunrise to sunset, white from sunset to sunrise: the ring's
  /// own, not the ink, which turns in mid-twilight. Grey in Always On, where
  /// black would vanish and white would be the brightest thing on the
  /// screen.
  private func ringColor(_ phase: SunPhase) -> Color {
    if isDimmed { return Color(white: 0.45) }
    return phase.isDaytime ? Color(white: 0.05, opacity: 0.85) : Color(white: 1, opacity: 0.9)
  }

  /// The reading large, its label beneath, and its flipside beneath that in
  /// smaller type, all sized to the screen's width so they read the same on
  /// every case size.
  @ViewBuilder private func readings(_ colors: TextColors, width: CGFloat) -> some View {
    if let reading = moment.reading {
      VStack(spacing: 0) {
        Text(reading.display)
          .font(.reading(size: width * 0.29))
          .foregroundStyle(colors.primary)
        Text(reading.label.rawValue)
          .font(.reading(size: width * 0.11))
          .foregroundStyle(colors.label)
        if let flipside = moment.flipside {
          Text(flipside.text)
            .font(.reading(size: width * 0.075))
            .foregroundStyle(colors.label)
            .padding(.top, width * 0.05)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .accessibilityElement(children: .combine)
      .accessibilityLabel(moment.spoken ?? reading.spoken)
    } else {
      VStack(spacing: 6) {
        Text("—")
          .font(.reading(size: width * 0.2))
          .foregroundStyle(colors.primary)
        Text("The sun doesn’t cross the horizon here now.")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(colors.secondary)
          .multilineTextAlignment(.center)
      }
    }
  }
}

extension TextColors {
  /// Always On, on black: bright enough to read with the wrist down, short of
  /// full white, which the system would dim anyway.
  static let dimmed = TextColors(
    primary: Color(white: 0.85), label: Color(white: 0.55), secondary: Color(white: 0.55))
}

/// The ring round the screen's edge, filling clockwise from six as the phase
/// under way runs and starting again empty at each crossing, as the Garmin
/// face's does. What the phase has yet to run isn't drawn, so the sky shows
/// through it.
///
/// It keeps an even distance from the display's own rounded corners, which
/// only `ConcentricRectangle` knows: watchOS doesn't publish a display's
/// corner radius, and any guess at one leaves the gap visibly uneven where
/// the ring turns. So there's no ring before watchOS 26, which brought it.
struct PhaseRing: View {
  let progress: Double
  let color: Color

  var body: some View {
    if #available(watchOS 26, *) {
      GeometryReader { geometry in
        let lineWidth = max(geometry.size.width * 0.03, 4)
        let style = StrokeStyle(lineWidth: lineWidth, lineCap: .butt)
        let end = Self.sixOClock + progress
        // From six round to the path's own end, then on from its start when
        // the phase is more than three quarters through.
        ZStack {
          ConcentricRectangle()
            .trim(from: Self.sixOClock, to: min(end, 1))
            .stroke(color, style: style)
          ConcentricRectangle()
            .trim(from: 0, to: max(end - 1, 0))
            .stroke(color, style: style)
        }
        .padding(lineWidth / 2 + 1)
      }
    }
  }

  /// Where six o'clock is along the shape's outline, which starts at three
  /// and runs clockwise. A rounded rectangle is symmetric about both axes,
  /// so three to six is a quarter of the way round whatever its corners.
  private static let sixOClock = 0.25
}

/// Before there's a place: asking, finding, or turned away.
struct PlaceNeeded: View {
  let access: LocationModel.Access

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        Text("Horizon Time")
          .font(.reading(size: 20))
        switch access {
        case .denied:
          Text(
            "Horizon Time counts from sunrise and sunset where you are. To let it, turn on Location Services for it in Settings, under Privacy & Security."
          )
          .font(.footnote)
          .foregroundStyle(.secondary)
        case .undetermined, .granted:
          ProgressView()
          Text("Finding where you are…")
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
      }
      .multilineTextAlignment(.center)
      .frame(maxWidth: .infinity)
    }
  }
}

// MARK: - Previews

/// Midsummer in Lyon, as the iOS widget's previews have it.
private let previewCycle = SunCycle.on(CalendarDate(year: 2026, month: 6, day: 21), Moment.samplePlace)!

#Preview("Morning") {
  Face(moment: Moment(date: previewCycle.sunrise.addingTimeInterval(90 * 60), place: Moment.samplePlace), isDimmed: false)
}

#Preview("Dusk") {
  Face(moment: Moment(date: previewCycle.sunset.addingTimeInterval(25 * 60), place: Moment.samplePlace), isDimmed: false)
}

#Preview("Night") {
  Face(moment: Moment(date: previewCycle.sunset.addingTimeInterval(180 * 60), place: Moment.samplePlace), isDimmed: false)
}

#Preview("Always On") {
  Face(moment: Moment(date: previewCycle.sunset.addingTimeInterval(180 * 60), place: Moment.samplePlace), isDimmed: true)
}

#Preview("No place") {
  PlaceNeeded(access: .undetermined)
}
