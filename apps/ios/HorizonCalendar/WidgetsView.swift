import HorizonTimeKit
import SwiftUI

/// Settings' page showing live previews of all available Horizon Time and
/// Horizon Wave widgets for the Home Screen, Lock Screen, and StandBy.
struct WidgetsView: View {
  @Environment(LocationModel.self) private var location

  private static let samplePlace = HorizonCoordinates(latitude: 45.76, longitude: 4.84)

  var body: some View {
    TimelineView(.periodic(from: .now, by: 60)) { context in
      let place = location.coordinates ?? Self.samplePlace
      let snapshot = WidgetSnapshot(date: context.date, place: place)

      List {
        Section {
          HStack(spacing: 14) {
            HorizonTimeSmallPreview(snapshot: snapshot)
            HorizonTimeMediumPreview(snapshot: snapshot)
          }
          .frame(maxWidth: .infinity)
          .padding(.vertical, 6)
          .listRowBackground(Color.clear)
        } header: {
          Text("Horizon Time · Home Screen")
        } footer: {
          Text("Available in Small, Medium, and Large over the sky as it stands where you are.")
        }

        Section {
          VStack(spacing: 14) {
            // Inline
            HStack(spacing: 5) {
              if let reading = snapshot.reading {
                let isSunrise = reading.label == .pastrise || reading.label == .tilrise
                Image(systemName: isSunrise ? "sunrise.fill" : "sunset.fill")
                Text(reading.text)
              } else {
                Text("Horizon Time")
              }
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(.white)
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Capsule().strokeBorder(.white.opacity(0.25), lineWidth: 1))

            HStack(spacing: 20) {
              HorizonTimeCircularPreview(snapshot: snapshot)
              HorizonTimeRectangularPreview(snapshot: snapshot)
            }
          }
          .frame(maxWidth: .infinity)
          .padding(.vertical, 16)
          .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
              .fill(Color.black)
          )
          .listRowBackground(Color.clear)
        } header: {
          Text("Horizon Time · Lock Screen")
        } footer: {
          Text("Inline above the clock, or Circular and Rectangular below it.")
        }

        Section {
          HStack(spacing: 14) {
            HorizonWavePreview(snapshot: snapshot, isStandBy: true)
            HorizonWavePreview(snapshot: snapshot, isStandBy: false)
          }
          .frame(maxWidth: .infinity)
          .padding(.vertical, 6)
          .listRowBackground(Color.clear)
        } header: {
          Text("Horizon Wave · StandBy & Lock Screen")
        } footer: {
          Text("Day and night as a wave through the horizon, with a mark at the crossing and a dot for now.")
        }

        Section {
          Text("Home Screen: touch and hold an empty area, tap Edit → Add Widget, and choose Horizon Time & Calendar.")
          Text("Lock Screen: touch and hold the Lock Screen, tap Customize, and tap the widget row above or below the clock.")
        } header: {
          Text("How to Add")
        }
      }
      .navigationTitle("Widgets")
      .navigationBarTitleDisplayMode(.inline)
    }
  }
}

private struct WidgetSnapshot {
  let date: Date
  let reading: HorizonTime?
  let flipside: HorizonTime?
  let phase: SunPhase?
  let sky: Sky

  init(date: Date, place: HorizonCoordinates) {
    self.date = date
    reading = HorizonTime.at(date, place)
    flipside = HorizonTime.flipside(at: date, place)
    phase = SunCycle.containing(date, place).map { SunPhase($0, at: date) }
    sky = Sky.at(date, place, focus: SkyPoint(x: 0.3, y: 0.65))
  }
}

private struct SkyCardBackground: View {
  let sky: Sky

  var body: some View {
    GeometryReader { geo in
      let center = UnitPoint(x: sky.glowCentre.x, y: sky.glowCentre.y)
      let count = max(sky.glow.count - 1, 1)
      let stops = sky.glow.enumerated().map { index, color in
        Gradient.Stop(
          color: Color(
            .sRGB,
            red: Double(color.red) / 255,
            green: Double(color.green) / 255,
            blue: Double(color.blue) / 255
          ),
          location: Double(index) / Double(count)
        )
      }
      let radius = max(geo.size.width, geo.size.height) * sky.glowCentre.reach
      RadialGradient(
        stops: stops,
        center: center,
        startRadius: 0,
        endRadius: max(radius, 1)
      )
    }
  }
}

private struct HorizonTimeSmallPreview: View {
  let snapshot: WidgetSnapshot

  var body: some View {
    let primary: Color = snapshot.sky.scheme == .light ? .black : .white
    let secondary: Color = primary.opacity(0.75)

    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: 0)
      if let reading = snapshot.reading {
        Text(reading.display)
          .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
          .foregroundStyle(primary)
        Text(reading.label.rawValue)
          .font(.system(size: 15, weight: .bold, design: .rounded))
          .foregroundStyle(secondary)
        if let flipside = snapshot.flipside {
          Text(flipside.text)
            .font(.system(size: 12, weight: .semibold, design: .rounded).monospacedDigit())
            .foregroundStyle(secondary)
            .padding(.top, 2)
        }
      } else {
        Text("—")
          .font(.system(size: 30, weight: .bold, design: .rounded))
          .foregroundStyle(primary)
      }
    }
    .lineLimit(1)
    .minimumScaleFactor(0.6)
    .padding(14)
    .frame(width: 136, height: 136, alignment: .bottomLeading)
    .background(SkyCardBackground(sky: snapshot.sky))
    .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: 22, style: .continuous)
        .strokeBorder(Color(uiColor: .separator), lineWidth: 0.5)
    }
  }
}

private struct HorizonTimeMediumPreview: View {
  let snapshot: WidgetSnapshot

  var body: some View {
    let primary: Color = snapshot.sky.scheme == .light ? .black : .white
    let secondary: Color = primary.opacity(0.75)

    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: 0)
      if let reading = snapshot.reading {
        Text(
          "\(Text(reading.display).foregroundStyle(primary)) \(Text(reading.label.rawValue).foregroundStyle(secondary))"
        )
        .font(.system(size: 26, weight: .bold, design: .rounded).monospacedDigit())
        if let flipside = snapshot.flipside {
          Text(flipside.text)
            .font(.system(size: 12, weight: .semibold, design: .rounded).monospacedDigit())
            .foregroundStyle(secondary)
            .padding(.top, 2)
        }
      } else {
        Text("—")
          .font(.system(size: 26, weight: .bold, design: .rounded))
          .foregroundStyle(primary)
      }
    }
    .lineLimit(1)
    .minimumScaleFactor(0.6)
    .padding(14)
    .frame(maxWidth: .infinity)
    .frame(height: 136, alignment: .bottomLeading)
    .background(SkyCardBackground(sky: snapshot.sky))
    .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: 22, style: .continuous)
        .strokeBorder(Color(uiColor: .separator), lineWidth: 0.5)
    }
  }
}

private struct HorizonTimeCircularPreview: View {
  let snapshot: WidgetSnapshot

  var body: some View {
    let progress = snapshot.phase?.progress(at: snapshot.date) ?? 0.5
    ZStack {
      Circle()
        .stroke(.white.opacity(0.25), lineWidth: 4)
      Circle()
        .trim(from: 0, to: progress)
        .stroke(.white, style: StrokeStyle(lineWidth: 4, lineCap: .round))
        .rotationEffect(.degrees(-90))
      if let reading = snapshot.reading {
        VStack(spacing: 0) {
          Text(reading.display)
            .font(.system(size: 13, weight: .bold, design: .rounded).monospacedDigit())
          Text(reading.label.rawValue)
            .font(.system(size: 8, weight: .semibold, design: .rounded))
            .foregroundStyle(.white.opacity(0.75))
        }
        .foregroundStyle(.white)
      }
    }
    .frame(width: 58, height: 58)
  }
}

private struct HorizonTimeRectangularPreview: View {
  let snapshot: WidgetSnapshot

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      if let reading = snapshot.reading {
        Text(
          "\(Text(reading.display).font(.system(size: 20, weight: .bold, design: .rounded).monospacedDigit()).foregroundStyle(.white)) \(Text(reading.label.rawValue).font(.system(size: 11, weight: .semibold, design: .rounded)).foregroundStyle(.white.opacity(0.75)))"
        )
        if let flipside = snapshot.flipside {
          Text(flipside.text)
            .font(.system(size: 11, weight: .medium, design: .rounded).monospacedDigit())
            .foregroundStyle(.white.opacity(0.7))
        }
      } else {
        Text("Horizon Time")
          .font(.caption.weight(.semibold))
          .foregroundStyle(.white)
      }
    }
    .lineLimit(1)
    .minimumScaleFactor(0.7)
    .padding(.horizontal, 12)
    .padding(.vertical, 10)
    .frame(width: 150, alignment: .leading)
    .background(
      RoundedRectangle(cornerRadius: 12, style: .continuous)
        .strokeBorder(.white.opacity(0.25), lineWidth: 1)
    )
  }
}

private struct HorizonWavePreview: View {
  let snapshot: WidgetSnapshot
  let isStandBy: Bool

  var body: some View {
    let phase = snapshot.phase
    let wave = phase.map { PreviewWave($0, at: snapshot.date) }

    GeometryReader { geo in
      let rect = CGRect(origin: .zero, size: geo.size)
      if let wave {
        ZStack {
          PreviewWaveLine(wave: wave)
            .stroke(.white.opacity(isStandBy ? 0.55 : 0.7), style: StrokeStyle(lineWidth: isStandBy ? 2 : 1.5, lineCap: .round))
          Capsule()
            .fill(.white.opacity(0.6))
            .frame(width: isStandBy ? 14 : 12, height: 1.5)
            .position(wave.point(at: 0.5, in: rect))
          Circle()
            .fill(.white)
            .shadow(color: .white.opacity(0.6), radius: 3)
            .frame(width: isStandBy ? 9 : 8, height: isStandBy ? 9 : 8)
            .position(wave.point(at: wave.now, in: rect))
        }
      }
    }
    .frame(height: isStandBy ? 110 : 72)
    .frame(maxWidth: .infinity)
    .background(
      RoundedRectangle(cornerRadius: isStandBy ? 22 : 14, style: .continuous)
        .fill(isStandBy ? Color.black : Color(white: 0.12))
    )
    .overlay {
      RoundedRectangle(cornerRadius: isStandBy ? 22 : 14, style: .continuous)
        .strokeBorder(Color(uiColor: .separator), lineWidth: 0.5)
    }
  }
}

private struct PreviewWave {
  let crossing: HorizonCrossing
  let now: Double

  init(_ phase: SunPhase, at date: Date) {
    let progress = phase.progress(at: date)
    if progress <= 0.5 {
      crossing = phase.startCrossing
      now = 0.5 + progress / 2
    } else {
      crossing = phase.endCrossing
      now = 0.5 - (1 - progress) / 2
    }
  }

  func point(at x: Double, in rect: CGRect) -> CGPoint {
    let height = sin(2 * .pi * x) * (crossing == .sunset ? 1 : -1)
    return CGPoint(
      x: rect.minX + x * rect.width,
      y: rect.minY + rect.height * (0.5 - 0.28 * height)
    )
  }
}

private struct PreviewWaveLine: Shape {
  let wave: PreviewWave

  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: wave.point(at: 0, in: rect))
    for step in 1...120 {
      path.addLine(to: wave.point(at: Double(step) / 120, in: rect))
    }
    return path
  }
}
