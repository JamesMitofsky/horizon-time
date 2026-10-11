import EventKit
import HorizonTimeKit
import SwiftUI

/// A day's hours, top to bottom, with its timed events laid over them.
///
/// It lays out the frame every page shares (`DayFrame`), a day on from the
/// page before's, so a time of day is at the same height on every page and
/// only the sun's crossings move from one to the next. On a sun day the
/// day's own timeline runs from the middle of the night before to the
/// middle of the next (`Day.timeline`). Above and below it the frame shows
/// the few minutes of night either side that belong to the days before and
/// after, marked off from this one. Its gutter reads Horizon Time: the crossings, and between them
/// whole hours counted from the nearer crossing (`3:00 pastrise`), the same
/// reading the site gives, with the clock time beneath each. Day is left
/// white, golden hour and twilight are faintly tinted, and night is dark,
/// with whatever's written over it in light text. The timeline looks the
/// same in Dark Mode: it's laid out light throughout, and only night turns
/// its text.
///
/// It doesn't scroll itself: every page sits in one vertical scroll view,
/// so paging sideways keeps the clock where it was.
struct DayTimeline: View {
  let day: Day
  /// The stretch of time that's this day's.
  let span: DateInterval
  /// The stretch of time shown, top to bottom: the page's frame, which holds
  /// `span` and the ends of the days either side.
  let extent: DateInterval
  let events: [EKEvent]
  let coordinates: HorizonCoordinates
  let now: Date
  /// How far the first and last bands of shading run on above and below the
  /// timeline.
  let overhang: CGFloat
  /// How tall an hour is, which pinching the pages changes.
  let hourHeight: CGFloat
  let onSelect: (EKEvent) -> Void

  /// An hour's height before the person has pinched to change it.
  static let defaultHourHeight: CGFloat = 60
  private let gutterWidth: CGFloat = 96
  /// Room above the first line and below the last for their labels.
  static let edgeInset: CGFloat = 24
  /// Gutter labels closer than this to the one above are left out. Marks
  /// near a phase's midpoint can be minutes apart, where the count switches
  /// from one crossing to the other.
  private static let minimumLabelSpacing: CGFloat = 30
  /// The least an hour can be drawn, a little over the labels' spacing so
  /// rounding never brings two whole hours closer than it: however far the
  /// pages are pinched, every hour keeps its label.
  static let leastHourHeight: CGFloat = minimumLabelSpacing + 1
  private let minimumEventDuration: TimeInterval = 20 * 60

  var body: some View {
    let zones = Daylight.zones(over: extent, coordinates)
    GeometryReader { geometry in
      let eventsWidth = geometry.size.width - gutterWidth - 8
      ZStack(alignment: .topLeading) {
        shading(zones)
        gutter
        boundaries(width: geometry.size.width)
        middays(width: geometry.size.width)
        eventLayer(width: eventsWidth)
        nowLine(width: geometry.size.width)
      }
    }
    .frame(height: Self.height(of: extent, hourHeight: hourHeight))
    .background(alignment: .top) { runOn(zones.first, edge: .top) }
    .background(alignment: .bottom) { runOn(zones.last, edge: .bottom) }
    .background(.background)
    .environment(\.colorScheme, .light)
  }

  // MARK: Geometry

  /// The height of a timeline laying out `extent`, which is the same for
  /// every page, since every page's frame is as long.
  static func height(of extent: DateInterval, hourHeight: CGFloat) -> CGFloat {
    // y() already includes the inset above the first line.
    y(extent.end, in: extent, hourHeight: hourHeight) + edgeInset
  }

  /// The vertical position of an instant in a timeline laying out `extent`,
  /// measured from its top.
  static func y(_ instant: Date, in extent: DateInterval, hourHeight: CGFloat) -> CGFloat {
    let clamped = min(max(instant, extent.start), extent.end)
    return edgeInset + CGFloat(clamped.timeIntervalSince(extent.start) / 3600) * hourHeight
  }

  private func y(_ instant: Date) -> CGFloat { Self.y(instant, in: extent, hourHeight: hourHeight) }

  /// Whether a gutter line at `instant` is drawn: the frame's bottom edge
  /// included, where the next page's top line is drawn again.
  private func isShown(_ instant: Date) -> Bool {
    extent.start <= instant && instant <= extent.end
  }

  /// The sun cycles that reach into the frame: the day's own, and the ones
  /// either side where there are any.
  private var cycles: [SunCycle] {
    guard case .sun(let cycle) = day else { return [] }
    return [
      SunCycle.on(cycle.date.adding(days: -1), coordinates), cycle,
      SunCycle.on(cycle.date.adding(days: 1), coordinates),
    ].compactMap { $0 }
  }

  // MARK: Layers

  /// Golden hour, twilight and night (`Daylight`), each a band of its own
  /// tint, with day left white, so each crossing has golden hour on its daytime side and
  /// twilight on its night-time side, each as long as it really is. A
  /// midnight page is shaded too: polar night still has twilight at noon.
  /// The first and last bands also cover the insets above and below the
  /// frame, and run on past it (`runOn`).
  private func shading(_ zones: [Daylight.Zone]) -> some View {
    let height = Self.height(of: extent, hourHeight: hourHeight)
    return ZStack(alignment: .topLeading) {
      ForEach(zones.indices, id: \.self) { i in
        let zone = zones[i]
        let top = i == 0 ? 0 : y(zone.interval.start)
        let bottom = i == zones.count - 1 ? height : y(zone.interval.end)
        Rectangle()
          .fill(Self.tint(zone.phase))
          .frame(height: bottom - top)
          .offset(y: top)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityHidden(true)
  }

  /// The band at `edge` carried on past the timeline, `overhang` deep, so
  /// what shows beyond the page, behind the home indicator and when it's
  /// pulled past either end, is the tint the frame starts or ends in rather
  /// than a strip of white. It shows no more time: no lines, labels or
  /// events.
  private func runOn(_ zone: Daylight.Zone?, edge: VerticalEdge) -> some View {
    Rectangle()
      .fill(Self.tint(zone?.phase ?? .day))
      .frame(height: overhang)
      .offset(y: edge == .top ? -overhang : overhang)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }

  private static func tint(_ phase: Daylight.Phase) -> Color {
    switch phase {
    case .day: .clear
    case .goldenHour: Color(hex: 0xFFE6C2)
    case .twilight: Color(hex: 0xF3D3DC)
    case .night: Color(hex: 0x1A2340)
    }
  }

  /// The colour scheme for what's written at `instant`, or `points` below
  /// it: dark over night, so its text and hairlines turn light, and light
  /// everywhere else.
  private func scheme(at instant: Date, shiftedBy points: CGFloat = 0) -> ColorScheme {
    let shifted = instant.addingTimeInterval(Double(points / hourHeight) * 3600)
    return Daylight.phase(at: shifted, coordinates) == .night ? .dark : .light
  }

  /// How far a gutter label's two lines sit above and below its line, which
  /// may be either side of where night begins.
  private let labelLineOffset: CGFloat = 7

  private struct GutterLine: Identifiable {
    let instant: Date
    let primary: String
    let secondary: String
    let isCrossing: Bool
    var id: Date { instant }
  }

  private var gutterLines: [GutterLine] {
    var lines: [GutterLine]
    switch day {
    case .sun:
      func crossing(_ instant: Date, _ name: String) -> GutterLine {
        GutterLine(instant: instant, primary: name, secondary: clockTime(instant), isCrossing: true)
      }
      // Above sunrise is the night before, read against its own sunset, and
      // below the next sunrise is the next day, read against that. One
      // cycle's next sunrise is the next one's sunrise, so it's drawn once.
      let suns = cycles
      var crossings = suns.flatMap { [crossing($0.sunrise, "Sunrise"), crossing($0.sunset, "Sunset")] }
      if let last = suns.last { crossings.append(crossing(last.nextSunrise, "Sunrise")) }
      let marks = suns.flatMap(\.hourMarks).map {
        GutterLine(
          instant: $0.instant, primary: "\($0.display) \($0.label.rawValue)", secondary: clockTime($0.instant),
          isCrossing: false)
      }
      lines = (crossings + marks).filter { isShown($0.instant) }.sorted { $0.instant < $1.instant }
    case .midnight(_, let interval):
      // Whole hours on the clock, counted from the day's midnight, which
      // the frame's own edges needn't fall on.
      let first = (extent.start.timeIntervalSince(interval.start) / 3600).rounded(.up)
      let last = (extent.end.timeIntervalSince(interval.start) / 3600).rounded(.down)
      lines = stride(from: first, through: last, by: 1).map {
        let instant = interval.start.addingTimeInterval($0 * 3600)
        return GutterLine(instant: instant, primary: clockTime(instant), secondary: "", isCrossing: false)
      }
    }
    // Crossings always stay; an hour mark gives way to anything too close.
    var kept: [GutterLine] = []
    for line in lines {
      if !line.isCrossing, let last = kept.last, y(line.instant) - y(last.instant) < Self.minimumLabelSpacing {
        continue
      }
      if line.isCrossing, let last = kept.last, !last.isCrossing,
        y(line.instant) - y(last.instant) < Self.minimumLabelSpacing
      {
        kept.removeLast()
      }
      kept.append(line)
    }
    // An hour mark just above a crossing gives way too.
    return kept.enumerated().filter { index, line in
      guard !line.isCrossing, index + 1 < kept.count else { return true }
      let next = kept[index + 1]
      return !(next.isCrossing && y(next.instant) - y(line.instant) < Self.minimumLabelSpacing)
    }.map(\.element)
  }

  private var gutter: some View {
    ForEach(gutterLines) { line in
      HStack(alignment: .center, spacing: 6) {
        VStack(alignment: .trailing, spacing: 0) {
          Text(line.primary)
            .font(line.isCrossing ? .caption.weight(.semibold) : .caption2.monospacedDigit())
            .foregroundStyle(line.isCrossing ? .primary : .secondary)
            .environment(
              \.colorScheme,
              scheme(at: line.instant, shiftedBy: line.secondary.isEmpty ? 0 : -labelLineOffset))
          if !line.secondary.isEmpty {
            Text(line.secondary)
              .font(.caption2.monospacedDigit())
              .foregroundStyle(.tertiary)
              .environment(\.colorScheme, scheme(at: line.instant, shiftedBy: labelLineOffset))
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(width: gutterWidth - 6, alignment: .trailing)
        Rectangle()
          .fill(line.isCrossing ? Color.orange.opacity(0.6) : Color.secondary.opacity(0.25))
          .frame(height: line.isCrossing ? 1 : 0.5)
          .environment(\.colorScheme, scheme(at: line.instant))
      }
      .frame(height: 28)
      .offset(y: y(line.instant) - 14)
      .accessibilityElement(children: .combine)
    }
  }

  /// Where this day begins and where the next one does, across the events,
  /// wherever the frame shows more than this day's own span.
  @ViewBuilder private func boundaries(width: CGFloat) -> some View {
    if extent.start < span.start {
      boundary(at: span.start, name: weekday(day.date), width: width)
    }
    if span.end < extent.end {
      boundary(at: span.end, name: weekday(day.date.adding(days: 1)), width: width)
    }
  }

  /// Where the day called `name` begins: a hairline, with the day named
  /// only to VoiceOver.
  private func boundary(at instant: Date, name: String, width: CGFloat) -> some View {
    Rectangle()
      .fill(Color.secondary.opacity(0.5))
      .frame(width: width - gutterWidth, height: 1)
      .environment(\.colorScheme, scheme(at: instant))
      // Just above the instant, ending on the line.
      .offset(x: gutterWidth, y: y(instant) - 1)
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(name) starts here")
  }

  /// Where each day's count switches from `pastrise` to `tilset`: a dotted
  /// line across the events, so the longer gap between the hour marks
  /// either side reads as the two counts meeting rather than a missing
  /// hour. The night's switch is the boundary between days.
  private func middays(width: CGFloat) -> some View {
    ForEach(cycles.map(\.midday).filter(isShown), id: \.self) { midday in
      Path { path in
        path.move(to: CGPoint(x: gutterWidth, y: y(midday)))
        path.addLine(to: CGPoint(x: width, y: y(midday)))
      }
      .stroke(Color.secondary.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [2, 3]))
      .environment(\.colorScheme, scheme(at: midday))
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Midday, \(clockTime(midday)): from here the count runs to sunset")
    }
  }

  /// A date's day name in full, e.g. `Saturday`, for the date at noon.
  private func weekday(_ date: CalendarDate) -> String {
    var noon = date.components()
    noon.hour = 12
    return Calendar.current.date(from: noon)?.formatted(.dateTime.weekday(.wide)) ?? ""
  }

  private func eventLayer(width: CGFloat) -> some View {
    let placements = TimelineLayout.place(
      events.map { TimelineLayout.Item(id: $0.objectIdentifier, start: $0.startDate, end: $0.endDate) },
      minimumDuration: minimumEventDuration)
    return ForEach(events, id: \.objectIdentifier) { event in
      let placement = placements[event.objectIdentifier] ?? .init(column: 0, columns: 1)
      let columnWidth = width / CGFloat(placement.columns)
      let top = y(event.startDate)
      let bottom = max(y(event.endDate), top + CGFloat(minimumEventDuration / 3600) * hourHeight)
      EventBlock(
        event: event,
        reading: HorizonTime.at(event.startDate, coordinates)?.text,
        height: bottom - top - 2
      )
      .frame(width: max(0, columnWidth - 2), height: max(0, bottom - top - 2))
      // Read where its title is, at the top of what's shown of it.
      .environment(\.colorScheme, scheme(at: max(event.startDate, extent.start)))
      // Over before this day begins, or starting once the next has: one of
      // theirs. A zero-length event at the top is still this day's.
      .opacity(isOutsideSpan(event) ? 0.5 : 1)
      .offset(x: gutterWidth + 4 + CGFloat(placement.column) * columnWidth, y: top + 1)
      .onTapGesture { onSelect(event) }
    }
  }

  private func isOutsideSpan(_ event: EKEvent) -> Bool {
    event.startDate >= span.end || (event.endDate <= span.start && event.startDate != span.start)
  }

  @ViewBuilder private func nowLine(width: CGFloat) -> some View {
    if extent.start <= now && now < extent.end {
      HStack(spacing: 0) {
        Circle().fill(.red).frame(width: 8, height: 8)
        Rectangle().fill(.red).frame(height: 1.5)
      }
      .frame(width: width - gutterWidth)
      .offset(x: gutterWidth - 4, y: y(now) - 4)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
    }
  }
}

private struct EventBlock: View {
  let event: EKEvent
  let reading: String?
  let height: CGFloat

  var body: some View {
    let color = event.calendar.color
    HStack(spacing: 0) {
      Rectangle().fill(color).frame(width: 3)
      VStack(alignment: .leading, spacing: 1) {
        Text(event.title ?? "")
          .font(.caption.weight(.semibold))
          .lineLimit(height < 40 ? 1 : 2)
        if height >= 40 {
          Text([reading, clockTime(event.startDate)].compactMap { $0 }.joined(separator: " · "))
            .font(.caption2.monospacedDigit())
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }
      .padding(.horizontal, 5)
      .padding(.vertical, 3)
      Spacer(minLength: 0)
    }
    .frame(maxHeight: .infinity, alignment: .top)
    .background(color.opacity(0.18))
    .clipShape(.rect(cornerRadius: 5))
    .contentShape(.rect)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
  }
}

extension Color {
  /// An sRGB colour from its hex triplet, e.g. `0xFFE6C2`.
  fileprivate init(hex: UInt32) {
    self.init(
      .sRGB,
      red: Double(hex >> 16 & 0xFF) / 255,
      green: Double(hex >> 8 & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255)
  }
}
