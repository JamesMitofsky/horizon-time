import EventKit
import HorizonTimeKit
import SwiftUI

/// A day's hours, top to bottom, with its timed events laid over them.
///
/// On a sun day the timeline runs from an hour before sunrise, or before an
/// earlier event, to where the next day's begins (`Day.timeline`). It opens
/// there, but scrolls further up through the night before (`Day.window`),
/// which belongs to the day before and is marked off from this one. Its
/// gutter reads Horizon Time: the crossings, and between them whole hours
/// counted from the nearer crossing (`3:00 pastrise`), the same reading the
/// site gives, with the clock time beneath each. Daytime and nighttime are
/// shaded apart, and the timeline stays light in Dark Mode: the shading is
/// a faint tint, and over a dark background day and night both come out
/// black.
struct DayTimeline: View {
  let day: Day
  /// The stretch of time that's this day's, which the view opens at.
  let span: DateInterval
  /// The stretch of time shown, top to bottom: `span` and more of the night
  /// above it.
  let window: DateInterval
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
    let height = y(window.end) + edgeInset

    GeometryReader { viewport in
      ScrollViewReader { proxy in
        ScrollView {
          GeometryReader { geometry in
            let eventsWidth = geometry.size.width - gutterWidth - 8
            ZStack(alignment: .topLeading) {
              shading
              gutter
              boundary(width: geometry.size.width)
              eventLayer(width: eventsWidth)
              nowLine(width: geometry.size.width)
            }
          }
          .frame(height: height)
          .overlay(alignment: .topLeading) { scrollAnchor(viewportHeight: viewport.size.height) }
        }
        // Behind the ScrollView rather than its content, so the overscroll
        // past either end stays light too.
        .background(.background)
        .onAppear { proxy.scrollTo(Self.anchorID, anchor: .top) }
        // An early event can move where the day begins without moving the
        // window's top.
        .onChange(of: [span, window]) { proxy.scrollTo(Self.anchorID, anchor: .top) }
      }
    }
    .environment(\.colorScheme, .light)
  }

  // MARK: Geometry

  /// The vertical position of an instant, measured from the top of the view.
  private func y(_ instant: Date) -> CGFloat {
    let clamped = min(max(instant, window.start), window.end)
    return edgeInset + CGFloat(clamped.timeIntervalSince(window.start) / 3600) * hourHeight
  }

  /// Whether a gutter line at `instant` is drawn: the window's bottom edge
  /// included, where the next day's top line is drawn again.
  private func isShown(_ instant: Date) -> Bool {
    window.start <= instant && instant <= window.end
  }

  /// Whether there's night above this day's own span to scroll up into.
  private var hasNightBefore: Bool { window.start < span.start }

  // MARK: Layers

  @ViewBuilder private var shading: some View {
    if case .sun(let cycle) = day {
      let night = Color.indigo.opacity(0.10)
      VStack(spacing: 0) {
        night.frame(height: y(cycle.sunrise))
        Color.orange.opacity(0.06).frame(height: y(cycle.sunset) - y(cycle.sunrise))
        night
      }
    }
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
      lines = stride(from: 0.0, through: window.duration, by: 3600).map {
        let instant = window.start.addingTimeInterval($0)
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

  /// Where this day begins, across the events, when there's the end of the
  /// day before above it: a hairline with the day's name just above it.
  @ViewBuilder private func boundary(width: CGFloat) -> some View {
    if hasNightBefore {
      let name = weekday
      VStack(alignment: .trailing, spacing: 2) {
        Label(name, systemImage: "chevron.down")
          .font(.caption2.weight(.medium))
          .foregroundStyle(.secondary)
          .padding(.trailing, 6)
        Rectangle()
          .fill(Color.secondary.opacity(0.5))
          .frame(height: 1)
      }
      // The hairline at the bottom, on the line.
      .frame(width: width - gutterWidth, height: 20, alignment: .bottomTrailing)
      .offset(x: gutterWidth, y: y(span.start) - 20)
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(name) starts here")
    }
  }

  /// The day's name in full, e.g. `Saturday`, for its date at noon.
  private var weekday: String {
    var noon = day.date.components()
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
      // Over before this day begins: the end of one of the day before's.
      .opacity(event.endDate <= span.start ? 0.5 : 1)
      .offset(x: gutterWidth + 4 + CGFloat(placement.column) * columnWidth, y: top + 1)
      .onTapGesture { onSelect(event) }
    }
  }

  @ViewBuilder private func nowLine(width: CGFloat) -> some View {
    if window.start <= now && now < window.end {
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

  /// An invisible point to bring to the top of the screen: where this day
  /// begins, or, when now is on it, half a screen above now, but never above
  /// where the day begins. So the night before comes into view only by
  /// scrolling to it. Laid out with padding rather than an offset, which
  /// scrolling wouldn't see.
  private func scrollAnchor(viewportHeight: CGFloat) -> some View {
    // Room for the first line's label.
    let opening = y(span.start) - edgeInset
    let top = span.start <= now && now < span.end ? max(opening, y(now) - viewportHeight / 2) : opening
    return Color.clear
      .frame(width: 1, height: 1)
      .id(Self.anchorID)
      .padding(.top, top)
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

// MARK: - Previews

#if DEBUG
  /// A fixed day for the canvas: Lyon on Saturday 10 October 2026, with a few
  /// events made in memory, so the preview needs neither calendar nor
  /// location access. Built the way `DayPage` builds its timeline, so the
  /// span and window answer to the sample events as they would to real ones.
  @MainActor private enum TimelinePreview {
    static let coordinates = HorizonCoordinates(latitude: 45.764, longitude: 4.8357)
    static let date = CalendarDate(year: 2026, month: 10, day: 10)
    static let zone = TimeZone(identifier: "Europe/Paris")!

    static func timeline(at hour: Int, _ minute: Int) -> some View {
      // Clock labels format in the process's zone, which in the canvas is
      // the Mac's. The preview runs in a process of its own, so this reads
      // them in Lyon's without touching the app.
      NSTimeZone.default = zone
      var calendar = Calendar(identifier: .gregorian)
      calendar.timeZone = zone

      let events = sampleEvents(calendar)
      func eventStarts(_ interval: DateInterval) -> [Date] {
        events.map(\.startDate).filter { interval.start <= $0 && $0 < interval.end }
      }
      let day = Day.on(date, coordinates, calendar: calendar)
      let next = Day.on(date.adding(days: 1), coordinates, calendar: calendar)
      return DayTimeline(
        day: day,
        span: day.timeline(next: next, coordinates, eventStarts: eventStarts),
        window: day.window(next: next, coordinates, eventStarts: eventStarts),
        events: events,
        coordinates: coordinates,
        now: instant(hour, minute, calendar),
        onSelect: { _ in }
      )
    }

    private static func instant(_ hour: Int, _ minute: Int, _ calendar: Calendar) -> Date {
      var parts = date.components()
      parts.hour = hour
      parts.minute = minute
      return calendar.date(from: parts)!
    }

    private static func sampleEvents(_ calendar: Calendar) -> [EKEvent] {
      let store = EKEventStore()
      func eventCalendar(_ title: String, _ color: UIColor) -> EKCalendar {
        let eventCalendar = EKCalendar(for: .event, eventStore: store)
        eventCalendar.title = title
        eventCalendar.cgColor = color.cgColor
        return eventCalendar
      }
      let personal = eventCalendar("Personal", .systemBlue)
      let work = eventCalendar("Work", .systemGreen)
      func event(
        _ title: String, _ start: (Int, Int), minutes: Int, _ eventCalendar: EKCalendar
      ) -> EKEvent {
        let event = EKEvent(eventStore: store)
        event.title = title
        event.startDate = instant(start.0, start.1, calendar)
        event.endDate = event.startDate.addingTimeInterval(TimeInterval(minutes * 60))
        event.calendar = eventCalendar
        return event
      }
      return [
        // Before sunrise, so it pulls the day's top up to an hour above it.
        event("Run along the Saône", (6, 45), minutes: 45, personal),
        event("Croix-Rousse market", (9, 30), minutes: 90, personal),
        event("Lunch", (12, 30), minutes: 60, personal),
        // Overlaps lunch, for side-by-side columns.
        event("Call", (13, 0), minutes: 30, work),
        event("Fourvière at sunset", (18, 45), minutes: 60, personal),
        event("Dinner", (20, 15), minutes: 120, personal),
      ]
    }
  }

  // Each opens where the app would with now at that time: dawn at the top of
  // the day, dusk half a screen above now.
  #Preview("Dawn") {
    TimelinePreview.timeline(at: 7, 30)
  }

  #Preview("Dusk") {
    TimelinePreview.timeline(at: 19, 30)
  }
#endif
