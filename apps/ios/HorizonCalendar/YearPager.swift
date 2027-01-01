import HorizonTimeKit
import SwiftUI

/// The years side by side in a paging scroll view, as the days and weeks
/// are in theirs, each a page drawing its year of daylight at once.
///
/// A year's page lays every day of it side by side, January to December,
/// each a narrow column of its day's timeline over the frame every page
/// shares (`DayFrame`), shaded as a day's page is shaded. Aligned by UTC, a
/// time of day sits at the same height across the year, so the year's light
/// reads as one shape: the nights drawing in towards midwinter and out
/// towards midsummer, with sunrise and sunset curving through the seasons.
/// The clock's hours run level across it but step by the hour where
/// daylight saving changes the clock, and the events lie over it in their
/// calendars' colours, so where a year's hours go shows against the sun.
/// Tapping a day opens it on its own page.
///
/// The whole frame fits the screen: there's no scrolling up and down, and so
/// no pinch, since a year's columns are too narrow to read an event in.
///
/// The pages run ten years either side of the year the screen opened on.
struct YearPager: View {
  let today: CalendarDate
  /// The stretch of time every column lays out.
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  /// Told the first day of the year in view whenever it changes.
  let onShow: (CalendarDate) -> Void
  /// Asked to show a day of the year on its own page.
  let onOpen: (CalendarDate) -> Void

  /// The pages, each a year's first day.
  @State private var years: YearSpan
  /// The first day of the year in view. While that's this year it moves on
  /// with the rollover into the next, and otherwise it stays put.
  @State private var position: PagerPosition
  @State private var daylight = YearDaylightCache()
  @State private var events = YearEventsCache()

  private static let reach = 10

  /// Opens on the year holding `opening`, which is today unless the person
  /// was looking at another day before switching to years.
  init(
    today: CalendarDate, opening: CalendarDate, pageFrame: DayFrame, coordinates: HorizonCoordinates,
    now: Date, onShow: @escaping (CalendarDate) -> Void, onOpen: @escaping (CalendarDate) -> Void
  ) {
    self.today = today
    self.pageFrame = pageFrame
    self.coordinates = coordinates
    self.now = now
    self.onShow = onShow
    self.onOpen = onOpen
    // Read only when the pager is first made, as the day pager's are.
    years = YearSpan(first: opening.year - Self.reach, count: 2 * Self.reach + 1)
    position = PagerPosition(.firstOfYear(opening.year))
  }

  var body: some View {
    let calendar = Calendar.current
    let thisYear = CalendarDate.firstOfYear(today.year)
    let shown = position.date ?? thisYear

    GeometryReader { viewport in
      ScrollView(.horizontal) {
        LazyHStack(spacing: 0) {
          ForEach(years, id: \.self) { page in
            let year = daylight.year(
              position.date(at: page).year, frame: pageFrame, coordinates: coordinates, calendar: calendar)
            YearPage(year: year, events: events, today: today, now: now, onOpen: onOpen)
              .containerRelativeFrame(.horizontal)
              .frame(height: viewport.size.height)
          }
        }
        .scrollTargetLayout()
      }
      .scrollTargetBehavior(.paging)
      .scrollPosition(id: $position.page)
      .scrollIndicators(.hidden)
    }
    .onChange(of: thisYear) { old, new in
      if position.date == old { $position.move(to: new, from: old, within: years) }
    }
    .onChange(of: position.date) { _, new in
      if let new { onShow(new) }
    }
    .calendarBar(
      title: noon(of: shown, calendar: calendar)?.formatted(.dateTime.year()) ?? "",
      isAwayFromToday: shown != thisYear,
      onToday: { $position.move(to: thisYear, from: shown, within: years) }
    ) {
      YearDaylightSummary(
        year: daylight.year(shown.year, frame: pageFrame, coordinates: coordinates, calendar: calendar))
    }
  }
}

/// The first days of consecutive years, the dates a year's page goes by.
struct YearSpan: RandomAccessCollection, PagerPages {
  /// The first year.
  let first: Int
  let count: Int

  var startIndex: Int { 0 }
  var endIndex: Int { count }

  subscript(offset: Int) -> CalendarDate {
    .firstOfYear(first + offset)
  }

  func contains(_ page: CalendarDate) -> Bool {
    page.month == 1 && page.day == 1 && page.year >= first && page.year < first + count
  }

  func page(beside page: CalendarDate, later: Bool) -> CalendarDate {
    .firstOfYear(page.year + (later ? 1 : -1))
  }
}

/// Years of daylight worked out for the frame, place and zone they were
/// last asked for, a few at a time: the year in view and the ones beside
/// it, which a swipe goes between. A plain object, as a page's timeline
/// model cache is (`TimelineModelCache`), so filling it during layout isn't
/// a change of state.
final class YearDaylightCache {
  private struct Key: Hashable {
    let frame: DayFrame
    let coordinates: HorizonCoordinates
    let timeZone: TimeZone
  }

  private var key: Key?
  private var years: [Int: CalendarYear] = [:]

  func year(_ year: Int, frame: DayFrame, coordinates: HorizonCoordinates, calendar: Calendar) -> CalendarYear {
    let key = Key(frame: frame, coordinates: coordinates, timeZone: calendar.timeZone)
    if self.key != key {
      self.key = key
      years = [:]
    }
    if let built = years[year] { return built }
    let built = CalendarYear(year: year, frame: frame, coordinates: coordinates, calendar: calendar)
    years = years.filter { abs($0.key - year) <= 2 }
    years[year] = built
    return built
  }
}

/// A year's events as its page draws them: each a mark in every day it
/// falls on, cut to that day's own span, so a timed event over several days
/// is a mark in each.
struct YearMarks {
  struct Mark {
    /// The column, which is the day of the year counted from 0.
    let index: Int
    let start: Date
    let end: Date
  }

  let year: Int
  /// The marks, gathered by colour, so each colour is filled at once.
  let groups: [(color: Color, marks: [Mark])]
  /// How many events each day has, for VoiceOver.
  let counts: [Int]

  init(year: CalendarYear, events: [CalendarStore.EventTime], color: (String) -> Color) {
    let span = year.span
    var counts = Array(repeating: 0, count: year.columns.count)
    var byCalendar: [String: [Mark]] = [:]
    for event in events {
      // A zero-length event at the year's start is still the year's.
      guard event.start < span.end, event.end > span.start || event.start == span.start,
        var index = year.index(holding: max(event.start, span.start))
      else { continue }
      repeat {
        let day = year.columns[index].span
        let start = max(event.start, day.start)
        byCalendar[event.calendarID, default: []].append(
          Mark(index: index, start: start, end: max(start, min(event.end, day.end))))
        counts[index] += 1
        index += 1
      } while index < year.columns.count && year.columns[index].span.start < event.end
    }
    self.year = year.year
    groups = byCalendar.map { (color: color($0.key), marks: $0.value) }
    self.counts = counts
  }
}

/// Each year's events as last read, kept by year beside what they were read
/// for, so a page shows the ones it has while it reads them again, and a
/// swipe back to a year shows its events at once.
final class YearEventsCache {
  /// What a year's events were read for: anything that changes which
  /// events there are, or which day they fall on.
  struct Key: Hashable {
    let year: Int
    let frame: DayFrame
    let coordinates: HorizonCoordinates
    let timeZone: TimeZone
    let revision: Int
    let hidden: HiddenCalendars

    @MainActor init(year: CalendarYear, store: CalendarStore) {
      self.year = year.year
      frame = year.frame
      coordinates = year.coordinates
      timeZone = year.timeZone
      revision = store.revision
      hidden = store.hidden
    }
  }

  private var loaded: [Int: (key: Key, marks: YearMarks)] = [:]

  /// The events last read for `year`, whatever they were read for.
  func marks(for year: Int) -> YearMarks? {
    loaded[year]?.marks
  }

  /// The year's events for `key`, read off the main actor unless they've
  /// been read for it already, nil where the read was given up.
  @MainActor
  func load(_ key: Key, year: CalendarYear, store: CalendarStore) async -> YearMarks? {
    if let current = loaded[key.year], current.key == key { return current.marks }
    let times = await store.eventTimes(in: year.span)
    // A page that's gone, or moved on to another year or set of events,
    // has no use for these.
    guard !Task.isCancelled else { return nil }
    let marks = YearMarks(year: year, events: times) { store.color(ofCalendar: $0) ?? .accentColor }
    loaded = loaded.filter { abs($0.key - key.year) <= 2 }
    loaded[key.year] = (key, marks)
    return marks
  }
}

/// Where a year's page draws things: the chart of its days below a header
/// naming the months, beside a gutter of clock hours, its columns side by
/// side across the chart and its frame top to bottom down it.
private struct YearLayout {
  static let gutterWidth: CGFloat = 48
  static let headerHeight: CGFloat = 24
  static let trailingMargin: CGFloat = 8
  static let bottomMargin: CGFloat = 8

  let chart: CGRect
  let count: Int
  let duration: TimeInterval
  let displayScale: CGFloat

  init(size: CGSize, year: CalendarYear, displayScale: CGFloat) {
    chart = CGRect(
      x: Self.gutterWidth, y: Self.headerHeight,
      width: max(0, size.width - Self.gutterWidth - Self.trailingMargin),
      height: max(0, size.height - Self.headerHeight - Self.bottomMargin))
    count = year.columns.count
    duration = year.frame.duration
    self.displayScale = displayScale
  }

  /// How tall an hour of the frame is.
  var hourHeight: CGFloat { chart.height / CGFloat(duration / 3600) }

  /// The leading edge of column `index`, on the pixel grid, so neighbours
  /// meet without a seam; `count` gives the chart's trailing edge.
  func x(_ index: Int) -> CGFloat {
    snap(chart.minX + chart.width * CGFloat(index) / CGFloat(count))
  }

  /// The middle of column `index`.
  func middle(_ index: Int) -> CGFloat {
    (x(index) + x(index + 1)) / 2
  }

  /// The height of `instant` in a column laying out `extent`.
  func y(_ instant: Date, in extent: DateInterval) -> CGFloat {
    let offset = min(max(instant.timeIntervalSince(extent.start), 0), duration)
    return snap(chart.minY + chart.height * CGFloat(offset / duration))
  }

  /// The column under `x`, nil off the chart.
  func column(at x: CGFloat) -> Int? {
    guard chart.width > 0, x >= chart.minX, x < chart.maxX else { return nil }
    return min(count - 1, Int((x - chart.minX) / chart.width * CGFloat(count)))
  }

  /// Every how many hours the clock's hours are ruled and labelled: as
  /// often as leaves their labels room.
  var hourStep: Int {
    [1, 2, 3, 4, 6].first { CGFloat($0) * hourHeight >= 28 } ?? 12
  }

  private func snap(_ value: CGFloat) -> CGFloat {
    (value * displayScale).rounded() / displayScale
  }
}

/// A year's page: its days as columns of daylight, the months named over
/// them and the clock's hours beside, with the year's events laid over.
private struct YearPage: View {
  let year: CalendarYear
  let events: YearEventsCache
  let today: CalendarDate
  let now: Date
  let onOpen: (CalendarDate) -> Void

  @Environment(CalendarStore.self) private var store
  @Environment(\.displayScale) private var displayScale
  @State private var labels = YearLabelsCache()
  /// The events as the last read for this page left them, which the page
  /// watches so it draws them once they're read. It draws the cache's
  /// instead where that has them, since this page can be standing in for
  /// another year.
  @State private var loaded: YearMarks?
  /// The day VoiceOver is on, nil until it moves off the one it starts on.
  @State private var focus: Int?

  var body: some View {
    let marks = events.marks(for: year.year) ?? (loaded?.year == year.year ? loaded : nil)
    let names = labels.labels(for: year.year, calendar: .current)
    let todayIndex = year.index(of: today)
    let focused = min(focus ?? todayIndex ?? 0, year.columns.count - 1)
    // Worked out here, where the view is, rather than in the canvas, which
    // may draw elsewhere.
    let tints = Dictionary(
      uniqueKeysWithValues: [Daylight.Phase.day, .goldenHour, .twilight, .night].map { ($0, DayTimeline.tint($0)) })

    GeometryReader { geometry in
      let layout = YearLayout(size: geometry.size, year: year, displayScale: displayScale)
      ZStack(alignment: .topLeading) {
        Canvas { context, _ in
          YearChart(year: year, marks: marks, tints: tints, layout: layout, todayIndex: todayIndex, now: now)
            .draw(in: &context)
        }
        monthNames(names, layout: layout, todayIndex: todayIndex)
        hourNames(names, layout: layout)
      }
      .contentShape(.rect)
      .onTapGesture { location in
        if let index = layout.column(at: location.x) { onOpen(year.columns[index].date) }
      }
    }
    .background(.background)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Daylight through \(names.year)")
    .accessibilityValue(description(of: focused, marks: marks, isToday: focused == todayIndex))
    .accessibilityHint("Swipe up or down to go through the days, and double-tap to open the one you’re on.")
    .accessibilityAdjustableAction { direction in
      switch direction {
      case .increment: focus = min(focused + 1, year.columns.count - 1)
      case .decrement: focus = max(focused - 1, 0)
      @unknown default: break
      }
    }
    .accessibilityAction { onOpen(year.columns[focused].date) }
    .task(id: YearEventsCache.Key(year: year, store: store)) {
      if let marks = await events.load(.init(year: year, store: store), year: year, store: store) {
        loaded = marks
      }
    }
  }

  /// Each month's abbreviated name at the top of its first day's column,
  /// this month's in the primary colour.
  private func monthNames(_ names: YearLabels, layout: YearLayout, todayIndex: Int?) -> some View {
    ForEach(names.months) { month in
      let left = layout.x(month.index)
      let isThisMonth = todayIndex.map { month.index <= $0 && $0 < month.index + month.days } ?? false
      Text(month.name)
        .font(.caption2.weight(isThisMonth ? .semibold : .medium))
        .foregroundStyle(isThisMonth ? HierarchicalShapeStyle.primary : .secondary)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .frame(
          width: max(0, layout.x(month.index + month.days) - left - 2), height: YearLayout.headerHeight,
          alignment: .leading
        )
        .offset(x: left + 2)
    }
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .allowsHitTesting(false)
  }

  /// The ruled clock hours labelled in the gutter, at their heights in the
  /// year's first column, which their rules run on from.
  private func hourNames(_ names: YearLabels, layout: YearLayout) -> some View {
    let first = year.columns[0]
    let step = layout.hourStep
    let shown = first.clockHours.filter { hour in
      let y = layout.y(hour.instant, in: first.extent)
      return hour.hour % step == 0 && y > layout.chart.minY + 6 && y < layout.chart.maxY - 6
    }
    return ForEach(shown, id: \.hoursFromMidnight) { hour in
      Text(names.hours[hour.hour])
        .font(.caption2.monospacedDigit())
        .foregroundStyle(.secondary)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .frame(width: YearLayout.gutterWidth - 8, height: 16, alignment: .trailing)
        .offset(x: 2, y: layout.y(hour.instant, in: first.extent) - 8)
    }
    .dynamicTypeSize(...DynamicTypeSize.xLarge)
    .allowsHitTesting(false)
  }

  /// A day as VoiceOver reads it, e.g. `Tuesday, March 3, 11 hours 2
  /// minutes of daylight, sunrise 7:12, sunset 18:14, 3 events`.
  private func description(of index: Int, marks: YearMarks?, isToday: Bool) -> String {
    let column = year.columns[index]
    let name = noon(of: column.date, calendar: .current)?.formatted(.dateTime.weekday(.wide).month(.wide).day()) ?? ""
    var parts = [isToday ? "Today, \(name)" : name]
    if let crossings = column.crossings {
      let daylight = Duration.seconds((crossings.sunset.timeIntervalSince(crossings.sunrise) / 60).rounded() * 60)
      parts.append("\(daylight.formatted(.units(allowed: [.hours, .minutes], width: .wide))) of daylight")
      parts.append("sunrise \(clockTime(crossings.sunrise))")
      parts.append("sunset \(clockTime(crossings.sunset))")
    } else {
      parts.append("no sunrise or sunset")
    }
    if let count = marks?.counts[index] {
      parts.append(count == 1 ? "1 event" : "\(count) events")
    }
    return parts.joined(separator: ", ")
  }
}

/// What a year's page draws in its chart, drawn in one canvas: a year is a
/// few thousand rectangles of a point or so across, which a canvas the
/// screen's size fills at once, where a view for each would be thousands of
/// layers. Unlike a day's page, it's never taller than the screen, nor laid
/// out again by a pinch.
private struct YearChart {
  let year: CalendarYear
  let marks: YearMarks?
  /// Each phase's tint, as `DayTimeline.tint` gives it.
  let tints: [Daylight.Phase: Color]
  let layout: YearLayout
  let todayIndex: Int?
  let now: Date

  func draw(in context: inout GraphicsContext) {
    shading(in: &context)
    monthRules(in: &context)
    hourRules(in: &context)
    crossings(in: &context)
    events(in: &context)
    todayLine(in: &context)
  }

  /// Each day's phases of daylight down its column, in the tints a day's
  /// page shades them in, each phase gathered into one shape and filled
  /// once.
  private func shading(in context: inout GraphicsContext) {
    context.fill(Path(layout.chart), with: .color(tints[.day] ?? .clear))
    var bands: [Daylight.Phase: Path] = [:]
    for (index, column) in year.columns.enumerated() {
      let left = layout.x(index)
      let width = layout.x(index + 1) - left
      for zone in column.zones where zone.phase != .day {
        let top = layout.y(zone.interval.start, in: column.extent)
        let bottom = layout.y(zone.interval.end, in: column.extent)
        bands[zone.phase, default: Path()].addRect(CGRect(x: left, y: top, width: width, height: bottom - top))
      }
    }
    for (phase, band) in bands {
      context.fill(band, with: .color(tints[phase] ?? .clear))
    }
  }

  /// A hairline down the chart where each month after January begins.
  private func monthRules(in context: inout GraphicsContext) {
    var rules = Path()
    for (index, column) in year.columns.enumerated() where column.date.day == 1 && index > 0 {
      let x = layout.x(index)
      rules.move(to: CGPoint(x: x, y: layout.chart.minY))
      rules.addLine(to: CGPoint(x: x, y: layout.chart.maxY))
    }
    context.stroke(rules, with: .color(Color.secondary.opacity(0.3)), lineWidth: 0.5)
  }

  /// The clock's ruled hours across the year, each level from one column to
  /// the next, stepping where daylight saving moves the clock by an hour
  /// against the frame.
  private func hourRules(in context: inout GraphicsContext) {
    let step = layout.hourStep
    var rules = Path()
    // Where each hour's rule reached in the column before, by its count
    // from the column's midnight.
    var reached: [Int: CGFloat] = [:]
    for (index, column) in year.columns.enumerated() {
      let left = layout.x(index)
      let right = layout.x(index + 1)
      var reaches: [Int: CGFloat] = [:]
      for hour in column.clockHours where hour.hour % step == 0 {
        let y = layout.y(hour.instant, in: column.extent)
        if let before = reached[hour.hoursFromMidnight], before != y {
          rules.move(to: CGPoint(x: left, y: before))
          rules.addLine(to: CGPoint(x: left, y: y))
        }
        rules.move(to: CGPoint(x: left, y: y))
        rules.addLine(to: CGPoint(x: right, y: y))
        reaches[hour.hoursFromMidnight] = y
      }
      reached = reaches
    }
    context.stroke(rules, with: .color(Color.secondary.opacity(0.35)), lineWidth: 0.5)
  }

  /// Sunrise and sunset through the year, in the orange a day's page draws
  /// its crossings in, broken where the sun doesn't cross the horizon.
  private func crossings(in context: inout GraphicsContext) {
    for crossing in [HorizonCrossing.sunrise, .sunset] {
      var curve = Path()
      var isDrawing = false
      for (index, column) in year.columns.enumerated() {
        guard let times = column.crossings else {
          isDrawing = false
          continue
        }
        let instant = crossing == .sunrise ? times.sunrise : times.sunset
        let point = CGPoint(x: layout.middle(index), y: layout.y(instant, in: column.extent))
        if isDrawing { curve.addLine(to: point) } else { curve.move(to: point) }
        isDrawing = true
      }
      context.stroke(
        curve, with: .color(Color.orange.opacity(0.8)),
        style: StrokeStyle(lineWidth: 1.25, lineCap: .round, lineJoin: .round))
    }
  }

  /// Each event a mark down its days' columns, from its start to its end,
  /// however short, at least tall enough to see.
  private func events(in context: inout GraphicsContext) {
    guard let marks else { return }
    for group in marks.groups {
      var shape = Path()
      for mark in group.marks where mark.index < year.columns.count {
        let extent = year.columns[mark.index].extent
        let left = layout.x(mark.index)
        let top = layout.y(mark.start, in: extent)
        let bottom = max(layout.y(mark.end, in: extent), top + 1.5)
        shape.addRect(CGRect(x: left, y: top, width: layout.x(mark.index + 1) - left, height: bottom - top))
      }
      context.fill(shape, with: .color(group.color.opacity(0.85)))
    }
  }

  /// Today's column ruled in red, with a dot at now, as a day's page draws
  /// its line for now.
  private func todayLine(in context: inout GraphicsContext) {
    guard let todayIndex else { return }
    let column = year.columns[todayIndex]
    let x = layout.middle(todayIndex)
    var line = Path()
    line.move(to: CGPoint(x: x, y: layout.chart.minY))
    line.addLine(to: CGPoint(x: x, y: layout.chart.maxY))
    context.stroke(line, with: .color(.red), lineWidth: 1)
    if column.extent.contains(now) {
      let y = layout.y(now, in: column.extent)
      context.fill(Path(ellipseIn: CGRect(x: x - 4, y: y - 4, width: 8, height: 8)), with: .color(.red))
    }
  }
}

/// The words a year's page sets: the year's name, its months', and the
/// clock's hours.
private struct YearLabels {
  struct Month: Identifiable {
    /// The column of its first day.
    let index: Int
    let days: Int
    /// Abbreviated, e.g. `Mar`.
    let name: String
    var id: Int { index }
  }

  /// The year's name, e.g. `2026`.
  let year: String
  let months: [Month]
  /// Each hour of the day on the clock, 0 to 23, as an hour alone, e.g.
  /// `7 AM` or `07`.
  let hours: [String]
}

/// A year's labels for the last year they were asked for, so laying the
/// page out again, once a minute, formats nothing.
private final class YearLabelsCache {
  private var key: Int?
  private var labels: YearLabels?

  func labels(for year: Int, calendar: Calendar) -> YearLabels {
    if let labels, key == year { return labels }
    let first = CalendarDate.firstOfYear(year)
    let months = (1...12).map { month in
      let start = CalendarDate(year: year, month: month, day: 1)
      let end = month == 12 ? CalendarDate.firstOfYear(year + 1) : CalendarDate(year: year, month: month + 1, day: 1)
      return YearLabels.Month(
        index: start.days(since: first), days: end.days(since: start),
        name: noon(of: start, calendar: calendar)?.formatted(.dateTime.month(.abbreviated)) ?? "")
    }
    // The hours of a winter's day, on a clock no daylight saving moves.
    let hours = (0..<24).map { hour in
      var parts = CalendarDate(year: year, month: 1, day: 15).components()
      parts.hour = hour
      return calendar.date(from: parts)?.formatted(.dateTime.hour()) ?? ""
    }
    let built = YearLabels(
      year: noon(of: first, calendar: calendar)?.formatted(.dateTime.year()) ?? "", months: months, hours: hours)
    key = year
    labels = built
    return built
  }
}

/// How the daylight runs through the year: from its shortest day's to its
/// longest's, after a sun, e.g. `☀ 8h 24m – 15h 46m`.
private struct YearDaylightSummary: View {
  let year: CalendarYear

  var body: some View {
    Group {
      if let range = year.daylightRange, !year.hasMidnightDays {
        let shortest = Self.minutes(range.lowerBound)
        let longest = Self.minutes(range.upperBound)
        Text("\(daylightSymbol) \(Self.narrow(shortest)) – \(Self.narrow(longest))")
          .accessibilityLabel("From \(Self.wide(shortest)) to \(Self.wide(longest)) of daylight")
      } else if year.daylightRange == nil {
        Text("No sunrise or sunset")
          .accessibilityLabel(
            "The sun doesn’t cross the horizon here this year, so its days run midnight to midnight.")
      } else {
        Text("Some days without sunrise or sunset")
          .accessibilityLabel(
            "The sun doesn’t cross the horizon here on some days this year, which run midnight to midnight.")
      }
    }
    .font(.subheadline)
    .foregroundStyle(.secondary)
    .lineLimit(1)
  }

  /// A length in seconds, to the nearest minute, as the day view gives it.
  private static func minutes(_ seconds: TimeInterval) -> Duration {
    .seconds((seconds / 60).rounded() * 60)
  }

  private static func narrow(_ duration: Duration) -> String {
    duration.formatted(.units(allowed: [.hours, .minutes], width: .narrow))
  }

  private static func wide(_ duration: Duration) -> String {
    duration.formatted(.units(allowed: [.hours, .minutes], width: .wide))
  }
}
