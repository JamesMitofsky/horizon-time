import EventKit
import HorizonTimeKit
import SwiftUI

/// A day's hours, top to bottom, with its timed events laid over them.
///
/// On a sun day the timeline runs from an hour before sunrise, or before an
/// earlier event, to where the next day's begins (`Day.timeline`). Its
/// gutter reads Horizon Time: the crossings, and between them whole hours
/// counted from the nearer crossing (`3:00 pastrise`), the same reading the
/// site gives, with the clock time beneath each. Daytime and nighttime are
/// shaded apart, blending through twilight by the sun's elevation, and the
/// timeline stays light in Dark Mode: the shading is a faint tint, and over
/// a dark background day and night both come out black.
struct DayTimeline: View {
  let day: Day
  /// The stretch of time shown, top to bottom.
  let span: DateInterval
  let events: [EKEvent]
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  private let hourHeight: CGFloat = 60
  private let gutterWidth: CGFloat = 96
  /// Room above the first line and below the last for their labels.
  private let edgeInset: CGFloat = 24
  /// Gutter labels closer than this to the one above are left out. Marks
  /// near a phase's midpoint can be minutes apart, where the count switches
  /// from one crossing to the other.
  private let minimumLabelSpacing: CGFloat = 30
  private let minimumEventDuration: TimeInterval = 20 * 60

  var body: some View {
    // y() already includes the inset above the first line.
    let height = y(span.end) + edgeInset

    ScrollViewReader { proxy in
      ScrollView {
        GeometryReader { geometry in
          let eventsWidth = geometry.size.width - gutterWidth - 8
          ZStack(alignment: .topLeading) {
            shading(height: height)
            gutter
            eventLayer(width: eventsWidth)
            nowLine(width: geometry.size.width)
          }
        }
        .frame(height: height)
        .overlay(alignment: .topLeading) { scrollAnchor }
      }
      // Behind the ScrollView rather than its content, so the overscroll
      // past either end stays light too.
      .background(.background)
      .onAppear { proxy.scrollTo(Self.anchorID, anchor: .center) }
      .onChange(of: span) { proxy.scrollTo(Self.anchorID, anchor: .center) }
    }
    .environment(\.colorScheme, .light)
  }

  // MARK: Geometry

  /// The vertical position of an instant, measured from the top of the view.
  private func y(_ instant: Date) -> CGFloat {
    let clamped = min(max(instant, span.start), span.end)
    return edgeInset + CGFloat(clamped.timeIntervalSince(span.start) / 3600) * hourHeight
  }

  /// Whether a gutter line at `instant` is drawn: the span's bottom edge
  /// included, where the next day's top line is drawn again.
  private func isShown(_ instant: Date) -> Bool {
    span.start <= instant && instant <= span.end
  }

  // MARK: Layers

  /// Night's tint and day's, each laid on as far as it's that time of day
  /// (`Daylight`), so dawn and dusk shade from one into the other over as
  /// long as twilight really takes there. Each gradient holds its end values
  /// over the insets above and below the span.
  private func shading(height: CGFloat) -> some View {
    let samples = Daylight.samples(over: span, coordinates)
    func tint(_ color: Color, _ opacity: (Double) -> Double) -> LinearGradient {
      LinearGradient(
        stops: samples.map {
          Gradient.Stop(color: color.opacity(opacity($0.level)), location: y($0.instant) / height)
        },
        startPoint: .top, endPoint: .bottom)
    }
    return ZStack {
      tint(.indigo) { 0.10 * (1 - $0) }
      tint(.orange) { 0.06 * $0 }
    }
    .accessibilityHidden(true)
  }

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
    case .sun(let cycle):
      func crossing(_ instant: Date, _ name: String) -> GutterLine {
        GutterLine(instant: instant, primary: name, secondary: clockTime(instant), isCrossing: true)
      }
      var crossings = [
        crossing(cycle.sunrise, "Sunrise"), crossing(cycle.sunset, "Sunset"),
        crossing(cycle.nextSunrise, "Sunrise"),
      ]
      var hourMarks = cycle.hourMarks
      // Above sunrise is the night before, read against its own sunset.
      if let previous = SunCycle.on(cycle.date.adding(days: -1), coordinates) {
        crossings.append(crossing(previous.sunset, "Sunset"))
        hourMarks += previous.hourMarks.filter { $0.instant < cycle.sunrise }
      }
      let marks = hourMarks.map {
        GutterLine(
          instant: $0.instant, primary: "\($0.display) \($0.label.rawValue)", secondary: clockTime($0.instant),
          isCrossing: false)
      }
      lines = (crossings + marks).filter { isShown($0.instant) }.sorted { $0.instant < $1.instant }
    case .midnight:
      lines = stride(from: 0.0, through: span.duration, by: 3600).map {
        let instant = span.start.addingTimeInterval($0)
        return GutterLine(instant: instant, primary: clockTime(instant), secondary: "", isCrossing: false)
      }
    }
    // Crossings always stay; an hour mark gives way to anything too close.
    var kept: [GutterLine] = []
    for line in lines {
      if !line.isCrossing, let last = kept.last, y(line.instant) - y(last.instant) < minimumLabelSpacing {
        continue
      }
      if line.isCrossing, let last = kept.last, !last.isCrossing,
        y(line.instant) - y(last.instant) < minimumLabelSpacing
      {
        kept.removeLast()
      }
      kept.append(line)
    }
    // An hour mark just above a crossing gives way too.
    return kept.enumerated().filter { index, line in
      guard !line.isCrossing, index + 1 < kept.count else { return true }
      let next = kept[index + 1]
      return !(next.isCrossing && y(next.instant) - y(line.instant) < minimumLabelSpacing)
    }.map(\.element)
  }

  private var gutter: some View {
    ForEach(gutterLines) { line in
      HStack(alignment: .center, spacing: 6) {
        VStack(alignment: .trailing, spacing: 0) {
          Text(line.primary)
            .font(line.isCrossing ? .caption.weight(.semibold) : .caption2.monospacedDigit())
            .foregroundStyle(line.isCrossing ? .primary : .secondary)
          if !line.secondary.isEmpty {
            Text(line.secondary)
              .font(.caption2.monospacedDigit())
              .foregroundStyle(.tertiary)
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(width: gutterWidth - 6, alignment: .trailing)
        Rectangle()
          .fill(line.isCrossing ? Color.orange.opacity(0.6) : Color.secondary.opacity(0.25))
          .frame(height: line.isCrossing ? 1 : 0.5)
      }
      .frame(height: 28)
      .offset(y: y(line.instant) - 14)
      .accessibilityElement(children: .combine)
    }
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
      .offset(x: gutterWidth + 4 + CGFloat(placement.column) * columnWidth, y: top + 1)
      .onTapGesture { onSelect(event) }
    }
  }

  @ViewBuilder private func nowLine(width: CGFloat) -> some View {
    if span.start <= now && now < span.end {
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

  private static let anchorID = "timeline-anchor"

  /// An invisible point to scroll to: now when it's on this day, otherwise
  /// the top. Laid out with padding rather than an offset, which scrolling
  /// wouldn't see.
  private var scrollAnchor: some View {
    let target = span.start <= now && now < span.end ? now : span.start
    return Color.clear
      .frame(width: 1, height: 1)
      .id(Self.anchorID)
      .padding(.top, y(target))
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
