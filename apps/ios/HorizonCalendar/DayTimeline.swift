import EventKit
import HorizonTimeKit
import SwiftUI
import UIKit

/// A day's hours, top to bottom, with its timed events laid over them.
///
/// It lays out the frame every page shares (`DayFrame`), at the same offset
/// from each page's anchor: a day on from the page before's, so a time of
/// day is at the same height on every page and only the sun's crossings
/// move from one to the next, or as far from each page's sunrise, so
/// sunrise holds still and the clock moves. On a sun day the
/// day's own timeline runs from the middle of the night before to the
/// middle of the next (`Day.timeline`). Above and below it the frame shows
/// the few minutes of night either side that belong to the days before and
/// after, marked off from this one. Its gutter reads Horizon Time: the crossings, and between them
/// whole hours counted from the nearer crossing (`3:00 PR`, for pastrise), the same
/// reading the site gives in whole hours, with the clock time beneath each. Each part of
/// the day is a band of its own colour, a step from the one before, in the
/// device's appearance: light bands darkening from day to night under dark
/// text in Light Mode, dark bands lightening from day to night under light
/// text in Dark Mode (`tint`). So the text and hairlines take the system's
/// colours over every band.
///
/// It doesn't scroll itself: every page sits in one vertical scroll view,
/// so paging sideways keeps the clock where it was.
///
/// Everything it draws that doesn't depend on how tall an hour is comes
/// ready-made in its `Model`, so laying it out again, which a pinch does
/// every frame, is arithmetic on `hourHeight` and nothing else: no solar
/// maths, no date formatting, no reads from EventKit.
struct DayTimeline: View {
  let model: Model
  let now: Date
  /// How far the first and last bands of shading run on above and below the
  /// timeline.
  let overhang: CGFloat
  /// How tall an hour is, which pinching the pages changes.
  let hourHeight: CGFloat
  let onSelect: (EKEvent) -> Void

  @Environment(\.displayScale) private var displayScale

  /// An hour's height before the person has pinched to change it.
  static let defaultHourHeight: CGFloat = 60
  /// The room a gutter label keeps either side: from the screen's edge, and
  /// from the timeline.
  static let gutterMargin: CGFloat = 6
  /// The widest reading, `10:00 PR` in medium footnote at about 58
  /// points. Anything wider, a midnight page's clock hours among them,
  /// shrinks to fit.
  static let gutterLabelWidth: CGFloat = 58
  /// A day's gutter and a week's alike: a label between its two margins.
  static let gutterWidth: CGFloat = gutterMargin + gutterLabelWidth + gutterMargin
  /// Room above the first line and below the last for their labels.
  static let edgeInset: CGFloat = 24
  /// Gutter labels closer than this to the one above are left out. Marks
  /// near a phase's midpoint can be minutes apart, where the count switches
  /// from one crossing to the other.
  /// A label's height and a little more, so neighbours never touch.
  private static let minimumLabelSpacing: CGFloat = 34
  /// The least an hour can be drawn: three quarters of its height before
  /// any pinch, so the pages never draw so tight that their events are too
  /// short to read. However far they're pinched, it stays a little over the
  /// labels' spacing, so rounding never brings two whole hours closer than
  /// it and every hour keeps its label.
  static let leastHourHeight: CGFloat = max(defaultHourHeight * 0.75, minimumLabelSpacing + 1)
  /// The height of a gutter label, which its line runs through the middle of:
  /// a line of footnote over one of caption2.
  static let labelHeight: CGFloat = 32

  var body: some View {
    let lines = Self.shownLines(of: model, hourHeight: hourHeight, displayScale: displayScale)
    TimelineColumn(
      model: model, lines: lines, now: now,
      // The line for now runs on into the days either side, wherever the
      // page shows any of them.
      nowSpan: model.extent,
      overhang: overhang, hourHeight: hourHeight, leading: Self.gutterWidth, isCompact: false,
      onSelect: onSelect
    )
    .overlay(alignment: .topLeading) {
      ZStack(alignment: .topLeading) {
        ForEach(lines) { line in
          GutterLabel(line: line)
            .frame(width: Self.gutterLabelWidth, height: Self.labelHeight, alignment: .trailing)
            .offset(
              x: Self.gutterMargin,
              y: Self.y(line.instant, in: model.extent, hourHeight: hourHeight, displayScale: displayScale)
                - Self.labelHeight / 2)
        }
      }
    }
  }

  // MARK: Geometry

  /// The height of a timeline laying out `extent`.
  static func height(of extent: DateInterval, hourHeight: CGFloat) -> CGFloat {
    height(spanning: extent.duration, hourHeight: hourHeight)
  }

  /// The height of a timeline laying out `duration`, which is the same for
  /// every page, since every page's frame is as long.
  static func height(spanning duration: TimeInterval, hourHeight: CGFloat) -> CGFloat {
    // The insets above the first line and below the last.
    2 * edgeInset + CGFloat(duration / 3600) * hourHeight
  }

  /// The vertical position of an instant in a timeline laying out `extent`,
  /// measured from its top.
  static func y(_ instant: Date, in extent: DateInterval, hourHeight: CGFloat) -> CGFloat {
    let clamped = min(max(instant, extent.start), extent.end)
    return edgeInset + CGFloat(clamped.timeIntervalSince(extent.start) / 3600) * hourHeight
  }

  /// `y` on the pixel grid, so hairlines and text land on whole pixels at
  /// every hour height a pinch passes through rather than shimmering between
  /// them.
  static func y(
    _ instant: Date, in extent: DateInterval, hourHeight: CGFloat, displayScale: CGFloat
  ) -> CGFloat {
    (y(instant, in: extent, hourHeight: hourHeight) * displayScale).rounded() / displayScale
  }

  /// The model's gutter lines with those too close to the one above left
  /// out: crossings always stay, and an hour mark gives way to anything
  /// within `minimumLabelSpacing` of it, above or below.
  static func shownLines(of model: Model, hourHeight: CGFloat, displayScale: CGFloat) -> [Model.GutterLine] {
    func y(_ line: Model.GutterLine) -> CGFloat {
      Self.y(line.instant, in: model.extent, hourHeight: hourHeight, displayScale: displayScale)
    }
    var kept: [Model.GutterLine] = []
    for line in model.gutterLines {
      if !line.isCrossing, let last = kept.last, y(line) - y(last) < minimumLabelSpacing {
        continue
      }
      if line.isCrossing, let last = kept.last, !last.isCrossing, y(line) - y(last) < minimumLabelSpacing {
        kept.removeLast()
      }
      kept.append(line)
    }
    return kept.enumerated().filter { index, line in
      guard !line.isCrossing, index + 1 < kept.count else { return true }
      let next = kept[index + 1]
      return !(next.isCrossing && y(next) - y(line) < minimumLabelSpacing)
    }.map(\.element)
  }

  /// A phase's band, in the device's appearance. Each phase is a step on
  /// from the one before in OKLCH lightness, from day to night, so the
  /// shading reads as the light going in both appearances. In Light Mode
  /// day is the lightest band, white, then golden hour a warm cream,
  /// twilight a rose-peach and night a pale blue, every band light enough
  /// for dark text, night included. Dark Mode runs the other way: day is
  /// the darkest band, a near-black blue that sits with the system's own
  /// background, then a dark amber, a dark rose and a grey-blue night, the
  /// lightest, every band dark enough for light text, night included.
  /// Golden hour and twilight keep their hues in both appearances and
  /// trade only lightness. So no text has to change colour from one band
  /// to the next.
  static func tint(_ phase: Daylight.Phase) -> Color {
    switch phase {
    case .day: Color(light: 0xFFFFFF, dark: 0x0B111F)
    case .goldenHour: Color(light: 0xFFEED2, dark: 0x3B260D)
    case .twilight: Color(light: 0xFBD8D4, dark: 0x523431)
    case .night: Color(light: 0xC7D1E9, dark: 0x454E58)
    }
  }
}

/// A gutter line's text: the reading, or the crossing's name, with the
/// clock time beneath, right-aligned to the line it labels.
struct GutterLabel: View {
  let line: DayTimeline.Model.GutterLine
  /// How far the text shrinks before it's cut short.
  var minimumScaleFactor: CGFloat = 0.8

  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      Group {
        if let label = line.label {
          // The count and its label as one line, and the label spelled out
          // for VoiceOver.
          Text("\(line.primary) \(label.abbreviation)")
            .accessibilityLabel("\(line.primary) \(label.rawValue)")
        } else {
          Text(line.primary)
        }
      }
      .font(.footnote.weight(.medium).monospacedDigit())
      .foregroundStyle(.secondary)
      if !line.secondary.isEmpty {
        Text(line.secondary)
          .font(.caption2.monospacedDigit())
          .foregroundStyle(.tertiary)
      }
    }
    .lineLimit(1)
    .minimumScaleFactor(minimumScaleFactor)
    // Text shrinks only to fit the gutter's width, never the label's height,
    // so the clock time beneath stays the size of every other line's.
    .fixedSize(horizontal: false, vertical: true)
    .accessibilityElement(children: .combine)
  }
}

extension HorizonCrossing {
  /// What the crossing's called, in the gutter and to VoiceOver.
  var name: String {
    switch self {
    case .sunrise: "Sunrise"
    case .sunset: "Sunset"
    }
  }
}

extension HorizonLabel {
  /// The label's initials, for the gutter's narrow readings: `PR`, `TS`,
  /// `PS`, `TR`.
  var abbreviation: String {
    switch self {
    case .pastrise: "PR"
    case .tilset: "TS"
    case .pastset: "PS"
    case .tilrise: "TR"
    }
  }
}

/// A day's stretch of time as a timeline draws it, all but the gutter's
/// labels: the shading, the gutter's lines run across, where the days either
/// side begin, the middays, the events, and now. The day's page draws one
/// beside its gutter, and the week's page seven, beside one gutter for all
/// of them.
///
/// Laid out at any hour height from the model alone, as `DayTimeline` is.
struct TimelineColumn: View {
  let model: DayTimeline.Model
  /// The gutter's lines that are shown, whose rules run across.
  let lines: [DayTimeline.Model.GutterLine]
  let now: Date
  /// Where the line for now is drawn, when now is in it.
  let nowSpan: DateInterval
  /// How far the first and last bands of shading run on above and below the
  /// timeline.
  let overhang: CGFloat
  let hourHeight: CGFloat
  /// Where the rules, events and the rest begin: past the gutter, where
  /// there is one beside the column. The shading runs under it too.
  let leading: CGFloat
  /// Narrow, as a week's columns are: events take less room either side
  /// and show only their titles.
  let isCompact: Bool
  let onSelect: (EKEvent) -> Void

  @Environment(\.displayScale) private var displayScale

  /// The room either side of the events.
  private var eventInset: CGFloat { isCompact ? 1 : 4 }

  var body: some View {
    GeometryReader { geometry in
      let width = geometry.size.width
      ZStack(alignment: .topLeading) {
        shading
        rules(width: width)
        boundaries(width: width)
        middays(width: width)
        eventLayer(width: width - leading - 2 * eventInset)
        seasonLines(width: width)
        nowLine(width: width)
      }
    }
    .frame(height: DayTimeline.height(of: model.extent, hourHeight: hourHeight))
    .background(alignment: .top) { runOn(model.zones.first, edge: .top) }
    .background(alignment: .bottom) { runOn(model.zones.last, edge: .bottom) }
    .background(DayTimeline.tint(.day))
  }

  private func y(_ instant: Date) -> CGFloat {
    DayTimeline.y(instant, in: model.extent, hourHeight: hourHeight, displayScale: displayScale)
  }

  /// The band at `edge` carried on past the timeline, `overhang` deep, so
  /// what shows beyond the page, behind the home indicator and when it's
  /// pulled past either end, is the tint the frame starts or ends in rather
  /// than a strip of white. It shows no more time: no lines, labels or
  /// events.
  private func runOn(_ zone: Daylight.Zone?, edge: VerticalEdge) -> some View {
    Rectangle()
      .fill(DayTimeline.tint(zone?.phase ?? .day))
      .frame(height: overhang)
      .offset(y: edge == .top ? -overhang : overhang)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }

  /// Day, golden hour, twilight and night (`Daylight`), each a band of its
  /// own tint, so each crossing has golden hour on its daytime side and
  /// twilight on its night-time side, each as long as it really is. A
  /// midnight page is shaded too: polar night still has twilight at noon.
  /// The first and last bands also cover the insets above and below the
  /// frame, and run on past it (`runOn`).
  ///
  /// Plain rectangles, a layer of solid colour each, rather than one canvas:
  /// a canvas is a bitmap the size of the page, which at the tallest hour
  /// passes what the GPU will draw and went blank, and would be drawn
  /// again, whole, on every frame of a pinch.
  private var shading: some View {
    let height = DayTimeline.height(of: model.extent, hourHeight: hourHeight)
    return ForEach(model.zones.indices, id: \.self) { i in
      let zone = model.zones[i]
      let top = i == 0 ? 0 : y(zone.interval.start)
      let bottom = i == model.zones.count - 1 ? height : y(zone.interval.end)
      Rectangle()
        .fill(DayTimeline.tint(zone.phase))
        .frame(height: bottom - top)
        .offset(y: top)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityHidden(true)
  }

  /// Each gutter line run across, from the gutter's edge: the crossings in
  /// orange, the hours fainter.
  private func rules(width: CGFloat) -> some View {
    ForEach(lines) { line in
      Rectangle()
        .fill(line.isCrossing ? Color.orange.opacity(0.6) : Color.secondary.opacity(0.25))
        .frame(width: max(0, width - leading), height: line.isCrossing ? 1 : 0.5)
        // Centred on the instant, as it was when it ran through the middle
        // of its label.
        .offset(x: leading, y: y(line.instant) - (line.isCrossing ? 0.5 : 0.25))
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
  }

  /// Where this day begins and where the next one does, across the events,
  /// wherever the frame shows more than this day's own span, with the day
  /// named only to VoiceOver. On a sun cycle's page each is where the count
  /// switches from `pastset` to `tilrise`, so it's drawn as midday's switch
  /// is.
  private func boundaries(width: CGFloat) -> some View {
    ForEach(model.boundaries) { boundary in
      switchLine(at: boundary.instant, width: width)
        .accessibilityLabel("\(boundary.name) starts here")
    }
  }

  /// Where each day's count switches from `pastrise` to `tilset`, so the
  /// longer gap between the hour marks either side reads as the two counts
  /// meeting rather than a missing hour.
  private func middays(width: CGFloat) -> some View {
    ForEach(model.middays) { midday in
      switchLine(at: midday.instant, width: width)
        .accessibilityLabel("Midday, \(midday.clock): from here the count runs to sunset")
    }
  }

  /// A dotted line across the events, centred on `instant`, where one count
  /// gives way to the next: at midday, and at the night's switch that
  /// begins each day. Every switch is drawn alike, so none reads as more of
  /// a break than another.
  private func switchLine(at instant: Date, width: CGFloat) -> some View {
    Path { path in
      path.move(to: CGPoint(x: leading, y: y(instant)))
      path.addLine(to: CGPoint(x: width, y: y(instant)))
    }
    .stroke(Color.secondary.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [2, 3]))
    .allowsHitTesting(false)
    .accessibilityElement(children: .ignore)
  }

  private func eventLayer(width: CGFloat) -> some View {
    ForEach(model.events) { item in
      let placement = model.placements[item.id] ?? .init(column: 0, columns: 1)
      let columnWidth = width / CGFloat(placement.columns)
      let top = y(item.start)
      let bottom = max(y(item.end), top + CGFloat(DayTimeline.Model.minimumEventDuration / 3600) * hourHeight)
      EventBlock(item: item, height: bottom - top - 2, isCompact: isCompact)
        .frame(width: max(0, columnWidth - 2), height: max(0, bottom - top - 2))
        // Over before this day begins, or starting once the next has: one of
        // theirs. A zero-length event at the top is still this day's.
        .opacity(item.isOutsideSpan ? 0.5 : 1)
        .offset(x: leading + eventInset + CGFloat(placement.column) * columnWidth, y: top + 1)
        .onTapGesture { onSelect(item.event) }
    }
  }

  /// Each equinox and solstice the frame shows, at its instant: a line of
  /// its own colour across the events, over them, with a tag at its trailing
  /// end naming it and its clock time, or in a week's narrow column only its
  /// symbol. One that's another day's is drawn back as its events are.
  private func seasonLines(width: CGFloat) -> some View {
    ForEach(model.seasons) { season in
      let line = y(season.instant)
      ZStack(alignment: .topLeading) {
        Rectangle()
          .fill(SeasonMarkStyle.color)
          .frame(width: max(0, width - leading), height: 1.5)
          .offset(x: leading, y: line - 0.75)
        // Centred on the line by a frame of no height, which the tag
        // overflows evenly above and below, so the stack's top stays the
        // line's and the offsets place both alike.
        SeasonTag(season: season, isCompact: isCompact)
          .frame(width: max(0, width - leading - 2), height: 0, alignment: .trailing)
          .offset(x: leading, y: line)
      }
      .opacity(season.isOutsideSpan ? 0.5 : 1)
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(season.spoken)
    }
  }

  @ViewBuilder private func nowLine(width: CGFloat) -> some View {
    if nowSpan.start <= now && now < nowSpan.end {
      // The line spans exactly from `leading` to the far edge, the dot
      // centred on its start and overhanging it, so neither end falls short.
      Rectangle()
        .fill(.red)
        .frame(width: max(0, width - leading), height: 1.5)
        .overlay(alignment: .leading) {
          Circle().fill(.red).frame(width: 8, height: 8).offset(x: -4)
        }
        .offset(x: leading, y: y(now) - 0.75)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
  }
}

extension DayTimeline {
  /// What a timeline lays out, short of how tall an hour is: the frame's
  /// shading, every gutter line it might show with its text already
  /// formatted, where the days either side begin, the middays, and the
  /// events as plain values with their readings, clock times and columns
  /// worked out. Built once for a day, place and set of events, and laid out
  /// at any hour height from then on.
  struct Model {
    /// The stretch of time that's this day's.
    let span: DateInterval
    /// The stretch of time shown, top to bottom: the page's frame, which holds
    /// `span` and the ends of the days either side.
    let extent: DateInterval
    /// `extent` cut into its phases, in order.
    let zones: [Daylight.Zone]
    /// Every line the gutter could show, in order. Which are shown depends
    /// on how far apart they'd be, so the timeline decides.
    let gutterLines: [GutterLine]
    /// Where this day begins and where the next one does, wherever the
    /// frame shows more than this day's own span.
    let boundaries: [Boundary]
    /// Each day's midday that the frame shows.
    let middays: [Midday]
    let events: [EventItem]
    let placements: [ObjectIdentifier: TimelineLayout.Placement]
    /// The equinoxes and solstices the frame shows.
    let seasons: [SeasonItem]

    /// Events shorter than this are drawn as if they were this long.
    static let minimumEventDuration: TimeInterval = 20 * 60

    struct GutterLine: Identifiable {
      let instant: Date
      /// The reading's count, e.g. `3:00`, or the crossing's name.
      let primary: String
      /// The reading's label after its count, shown abbreviated, e.g. `TR`.
      var label: HorizonLabel? = nil
      let secondary: String
      /// The horizon crossing this line marks, if it marks one.
      var crossing: HorizonCrossing? = nil
      var id: Date { instant }
      var isCrossing: Bool { crossing != nil }
    }

    /// A midday, with its clock time for VoiceOver.
    struct Midday: Identifiable {
      let instant: Date
      let clock: String
      var id: Date { instant }
    }

    /// Where the day called `name` begins.
    struct Boundary: Identifiable {
      let instant: Date
      let name: String
      var id: Date { instant }
    }

    /// An equinox or solstice as the timeline draws it, named and timed once.
    struct SeasonItem: Identifiable {
      let instant: Date
      let mark: SeasonMark
      /// Its clock time, e.g. `15:45`.
      let clock: String
      /// Another day's: its instant is in the frame but not in this day's
      /// span.
      let isOutsideSpan: Bool
      var id: Date { instant }

      /// What VoiceOver reads for its line, e.g. `Spring equinox at 15:45`.
      var spoken: String { "\(mark.name) at \(clock)" }
    }

    /// An event as the timeline draws it, read from EventKit once. The
    /// event itself is kept only to hand on when it's tapped.
    struct EventItem: Identifiable {
      let event: EKEvent
      let id: ObjectIdentifier
      let title: String
      /// Its Horizon Time reading with its flipside, and its clock time,
      /// e.g. `3:00 pastrise (7:12 tilset) · 10:52`.
      let subtitle: String
      let start: Date
      let end: Date
      let color: Color
      /// Over before this day begins, or starting once the next has.
      let isOutsideSpan: Bool
    }

    init(day: Day, next: Day, extent: DateInterval, coordinates: HorizonCoordinates, events: [EKEvent]) {
      let span = day.timeline(next: next, coordinates)
      let zones = Daylight.zones(over: extent, coordinates)
      self.span = span
      self.extent = extent
      self.zones = zones

      func isShown(_ instant: Date) -> Bool { extent.start <= instant && instant <= extent.end }

      // The sun cycles that reach into the frame: the day's own, and the
      // ones either side where there are any.
      let cycles: [SunCycle] =
        switch day {
        case .sun(let cycle):
          [
            SunCycle.on(cycle.date.adding(days: -1), coordinates), cycle,
            SunCycle.on(cycle.date.adding(days: 1), coordinates),
          ].compactMap { $0 }
        case .midnight: []
        }

      switch day {
      case .sun:
        func crossing(_ instant: Date, _ crossing: HorizonCrossing) -> GutterLine {
          GutterLine(instant: instant, primary: crossing.name, secondary: clockTime(instant), crossing: crossing)
        }
        // Above sunrise is the night before, read against its own sunset, and
        // below the next sunrise is the next day, read against that. One
        // cycle's next sunrise is the next one's sunrise, so it's drawn once.
        var crossings = cycles.flatMap { [crossing($0.sunrise, .sunrise), crossing($0.sunset, .sunset)] }
        if let last = cycles.last { crossings.append(crossing(last.nextSunrise, .sunrise)) }
        let marks = cycles.flatMap(\.hourMarks).map {
          GutterLine(
            instant: $0.instant, primary: $0.display, label: $0.label, secondary: clockTime($0.instant))
        }
        gutterLines = (crossings + marks).filter { isShown($0.instant) }.sorted { $0.instant < $1.instant }
      case .midnight(_, let interval):
        // Whole hours on the clock, counted from the day's midnight, which
        // the frame's own edges needn't fall on.
        let first = (extent.start.timeIntervalSince(interval.start) / 3600).rounded(.up)
        let last = (extent.end.timeIntervalSince(interval.start) / 3600).rounded(.down)
        gutterLines = stride(from: first, through: last, by: 1).map {
          let instant = interval.start.addingTimeInterval($0 * 3600)
          return GutterLine(instant: instant, primary: clockTime(instant), secondary: "")
        }
      }

      var boundaries: [Boundary] = []
      if extent.start < span.start {
        boundaries.append(Boundary(instant: span.start, name: Self.weekday(day.date)))
      }
      if span.end < extent.end {
        boundaries.append(Boundary(instant: span.end, name: Self.weekday(day.date.adding(days: 1))))
      }
      self.boundaries = boundaries
      middays = cycles.map(\.midday).filter(isShown).map { Midday(instant: $0, clock: clockTime($0)) }
      // Each frame holds the ends of the days either side, so a mark there
      // shows on their pages too, drawn back on all but its own.
      seasons = Seasons.within(extent).map { event in
        SeasonItem(
          instant: event.instant,
          mark: SeasonMark(event.mark, latitude: coordinates.latitude),
          clock: clockTime(event.instant),
          isOutsideSpan: !(span.start <= event.instant && event.instant < span.end))
      }

      self.events = events.map { event in
        let start = event.startDate ?? extent.start
        let end = event.endDate ?? start
        // The reading first, its flipside after it in parentheses, as the
        // site writes the pair where it can't set the flipside smaller.
        let horizon: String? = HorizonTime.at(start, coordinates).map { reading in
          HorizonTime.flipside(at: start, coordinates).map { "\(reading.text) (\($0.text))" }
            ?? reading.text
        }
        return EventItem(
          event: event,
          id: event.objectIdentifier,
          title: event.title ?? "",
          subtitle: [horizon, clockTime(start)].compactMap { $0 }
            .joined(separator: " · "),
          start: start,
          end: end,
          color: event.calendar.color,
          // A zero-length event at the top is still this day's.
          isOutsideSpan: start >= span.end || (end <= span.start && start != span.start))
      }
      placements = TimelineLayout.place(
        self.events.map { TimelineLayout.Item(id: $0.id, start: $0.start, end: $0.end) },
        minimumDuration: Self.minimumEventDuration)
    }

    /// A date's day name in full, e.g. `Saturday`, for the date at noon.
    private static func weekday(_ date: CalendarDate) -> String {
      var noon = date.components()
      noon.hour = 12
      return Calendar.current.date(from: noon)?.formatted(.dateTime.weekday(.wide)) ?? ""
    }
  }
}

private struct EventBlock: View {
  let item: DayTimeline.Model.EventItem
  let height: CGFloat
  /// In a week's narrow column: the title alone, in smaller type, on as
  /// many lines as the block has room for, with its reading and clock time
  /// left to VoiceOver.
  let isCompact: Bool

  var body: some View {
    HStack(spacing: 0) {
      Rectangle().fill(item.color).frame(width: isCompact ? 2 : 3)
      VStack(alignment: .leading, spacing: 1) {
        Text(item.title)
          .font(isCompact ? .caption2.weight(.semibold) : .caption.weight(.semibold))
          .lineLimit(titleLines)
        if !isCompact && height >= 40 {
          Text(item.subtitle)
            .font(.caption2.monospacedDigit())
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }
      .padding(.horizontal, isCompact ? 2 : 5)
      .padding(.vertical, isCompact ? 2 : 3)
      Spacer(minLength: 0)
    }
    .frame(maxHeight: .infinity, alignment: .top)
    .background(item.color.opacity(0.18))
    .clipShape(.rect(cornerRadius: isCompact ? 3 : 5))
    .contentShape(.rect)
    .accessibilityElement(children: .combine)
    .accessibilityValue(isCompact ? item.subtitle : "")
    .accessibilityAddTraits(.isButton)
  }

  private var titleLines: Int {
    guard isCompact else { return height < 40 ? 1 : 2 }
    // About a line of caption2 for every 13 points, past the padding.
    return max(1, Int((height - 4) / 13))
  }
}

extension Color {
  /// A colour that follows the device's appearance: `light` in Light Mode,
  /// `dark` in Dark Mode, each an sRGB hex triplet, e.g. `0xFFEED2`.
  fileprivate init(light: UInt32, dark: UInt32) {
    self.init(
      uiColor: UIColor { traits in
        UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
      })
  }
}

extension UIColor {
  /// An sRGB colour from its hex triplet, e.g. `0xFFEED2`.
  fileprivate convenience init(hex: UInt32) {
    self.init(
      red: CGFloat(hex >> 16 & 0xFF) / 255,
      green: CGFloat(hex >> 8 & 0xFF) / 255,
      blue: CGFloat(hex & 0xFF) / 255,
      alpha: 1)
  }
}
