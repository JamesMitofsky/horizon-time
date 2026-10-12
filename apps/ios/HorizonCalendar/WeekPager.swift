import EventKit
import HorizonTimeKit
import SwiftUI

/// The weeks side by side in a paging scroll view, as the days are in theirs,
/// each a page of seven columns that begins on the calendar's first weekday.
///
/// Each column is a day's timeline, laying out that day's own frame
/// (`DayFrame`), so the alignment that holds a time of day or sunrise still
/// from one day's page to the next holds it at the same height across the
/// week's columns too. They share the day pages' vertical scroll view, its
/// pinch, and where it opens, so switching between a day and its week keeps
/// the hours the same height.
///
/// The pages run ten years either side of the week the screen opened on, as
/// the days do, and for the same reasons.
struct WeekPager: View {
  let today: CalendarDate
  /// The stretch of time every column lays out.
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  /// Told the first day of the week in view whenever it changes.
  let onShow: (CalendarDate) -> Void
  /// Asked to show a day of the week on its own page.
  let onOpen: (CalendarDate) -> Void
  let onSelect: (EKEvent) -> Void

  /// The pages, each a week's first day. Weeks begin on the weekday the
  /// calendar began them on when the pager was made, and the week holding a
  /// date is worked out from these rather than the calendar again, so the
  /// two always agree.
  @State private var weeks: DateSpan
  /// The first day of the week in view. While that's this week it moves on
  /// with the rollover into the next, and otherwise it stays put.
  @State private var position: CalendarDate?
  /// How many times the Today button has asked the pages to scroll back to
  /// where they opened. The pages act on each change.
  @State private var openingRequests = 0

  /// Ten years of weeks.
  private static let reach = 522

  /// Opens on the week holding `opening`, which is today unless the person
  /// was looking at another day before switching to weeks.
  init(
    today: CalendarDate, opening: CalendarDate, pageFrame: DayFrame, coordinates: HorizonCoordinates,
    now: Date, onShow: @escaping (CalendarDate) -> Void, onOpen: @escaping (CalendarDate) -> Void,
    onSelect: @escaping (EKEvent) -> Void
  ) {
    self.today = today
    self.pageFrame = pageFrame
    self.coordinates = coordinates
    self.now = now
    self.onShow = onShow
    self.onOpen = onOpen
    self.onSelect = onSelect
    // Read only when the pager is first made, as the day pager's are.
    let first = opening.startOfWeek(firstWeekday: Calendar.current.firstWeekday)
    _weeks = State(
      initialValue: DateSpan(start: first.adding(days: -7 * Self.reach), count: 2 * Self.reach + 1, step: 7))
    _position = State(initialValue: first)
  }

  var body: some View {
    let calendar = Calendar.current
    let thisWeek = week(holding: today)
    let shown = position ?? thisWeek

    TimelinePages(
      today: today,
      pageFrame: pageFrame,
      coordinates: coordinates,
      now: now,
      pages: weeks,
      position: $position,
      openingRequests: openingRequests,
      headerHeight: WeekPage.headerHeight
    ) { start, metrics in
      WeekPage(
        start: start,
        today: today,
        pageFrame: pageFrame,
        coordinates: coordinates,
        now: now,
        metrics: metrics,
        onOpen: onOpen,
        onSelect: onSelect
      )
    }
    .onChange(of: thisWeek) { old, new in
      if position == old { move(to: new) }
    }
    .onChange(of: position) { _, new in
      if let new { onShow(new) }
    }
    .calendarBar(
      title: title(shown, calendar: calendar),
      isAwayFromToday: shown != thisWeek,
      onToday: {
        move(to: thisWeek)
        openingRequests += 1
      }
    ) {
      Text(title(shown, calendar: calendar))
        .font(.title2.weight(.bold))
        .lineLimit(1)
        .accessibilityAddTraits(.isHeader)
      WeekDaylightSummary(
        first: Day.on(shown, coordinates, calendar: calendar),
        last: Day.on(shown.adding(days: 6), coordinates, calendar: calendar))
    }
  }

  /// The first day of the week holding `date`, as the pages divide weeks.
  private func week(holding date: CalendarDate) -> CalendarDate {
    let days = date.days(since: weeks.start)
    return date.adding(days: -((days % 7 + 7) % 7))
  }

  /// Pages to the week beginning `target`, sliding it in when it's next to
  /// the week in view. Further away it's shown at once, as the days are.
  private func move(to target: CalendarDate) {
    guard weeks.contains(target) else { return }
    let current = position ?? week(holding: today)
    if target == current.adding(days: 7) || target == current.adding(days: -7) {
      withAnimation { position = target }
    } else {
      position = target
    }
  }

  /// The month the week falls in, e.g. `October 2026`, or the months either
  /// side where it spans two, e.g. `Sep – Oct 2026`.
  private func title(_ start: CalendarDate, calendar: Calendar) -> String {
    guard let first = noon(of: start, calendar: calendar),
      let last = noon(of: start.adding(days: 6), calendar: calendar)
    else { return "" }
    if calendar.isDate(first, equalTo: last, toGranularity: .month) {
      return first.formatted(.dateTime.month(.wide).year())
    }
    return (first..<last).formatted(.interval.month(.abbreviated).year())
  }
}

/// A week's page: a gutter, then the week's seven days side by side, each
/// its own timeline (`TimelineColumn`) over its own frame, under a header
/// naming them that stays pinned below the bar as the timelines scroll.
///
/// One gutter reads for all seven, so it reads one day: today, where the
/// week holds it, and otherwise the week's first day, beside it. The others'
/// crossings and hours are their own, drawn across each column, and differ
/// from it by the few minutes the sun moves in a week. Aligned by UTC, its
/// clock times read for every column, except across a change of daylight
/// saving, which moves the clock by the hour; aligned by Horizon Time, its
/// readings up to midday do.
private struct WeekPage: View {
  /// The week's first day.
  let start: CalendarDate
  let today: CalendarDate
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  let metrics: PageMetrics
  let onOpen: (CalendarDate) -> Void
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var days = WeekDaysCache()
  @State private var gutterModel = TimelineModelCache()

  /// The height of the header naming the days.
  static let headerHeight: CGFloat = 46
  /// Narrower than a day's, to leave the columns room: its labels shrink a
  /// little further to fit.
  static let gutterWidth: CGFloat = 68

  var body: some View {
    let week = days.days(from: start, pageFrame: pageFrame, coordinates: coordinates)
    let reference = week.first { $0.date == today } ?? week[0]
    let gutter = gutterModel.model(
      day: reference.day, next: reference.next, extent: reference.extent, coordinates: coordinates,
      store: store, readsEvents: false)

    HStack(spacing: 0) {
      WeekGutter(model: gutter, hourHeight: metrics.hourHeight)
        .frame(width: Self.gutterWidth)
      ForEach(week) { day in
        WeekColumn(day: day, coordinates: coordinates, now: now, metrics: metrics, onSelect: onSelect)
          .frame(maxWidth: .infinity)
          // A hairline between days, at each one's leading edge.
          .overlay(alignment: .leading) {
            Rectangle()
              .fill(Color.secondary.opacity(0.3))
              .frame(width: 0.5)
              .allowsHitTesting(false)
              .accessibilityHidden(true)
          }
      }
    }
    .padding(.top, Self.headerHeight)
    .overlay(alignment: .top) {
      WeekHeader(week: week, today: today, onOpen: onOpen)
        .frame(height: Self.headerHeight)
        // Pinned below the bar: moved down by however far the page's top
        // has scrolled up past it, and never up, so a pull past the top
        // carries it down with the page. A visual effect rather than state,
        // so scrolling doesn't lay the page out again each frame.
        .visualEffect { [topInset = metrics.topInset] content, geometry in
          content.offset(y: max(0, topInset - geometry.frame(in: .scrollView(axis: .vertical)).minY))
        }
    }
  }
}

/// One of a week's days, with everything about it that doesn't change
/// while the week is on screen worked out, its labels included, so laying the
/// week out again at a new hour height formats nothing.
private struct WeekDay: Identifiable {
  let date: CalendarDate
  let day: Day
  /// The day after, whose top is where this one's timeline ends.
  let next: Day
  /// The frame this day's column lays out.
  let extent: DateInterval
  /// Its weekday, short, e.g. `Mon`.
  let weekday: String
  /// Its day of the month, e.g. `12`.
  let number: String
  /// Its name in full, for VoiceOver, e.g. `Monday, October 12`.
  let name: String

  var id: CalendarDate { date }
}

/// A week's days for the last week, frame and place they were asked for,
/// for the same reason a page keeps its timeline model (`TimelineModelCache`):
/// the sun's maths and the labels' formatting run once a week, not once a
/// frame of a pinch.
private final class WeekDaysCache {
  private struct Key: Hashable {
    let start: CalendarDate
    let pageFrame: DayFrame
    let coordinates: HorizonCoordinates
  }

  private var key: Key?
  private var days: [WeekDay] = []

  func days(from start: CalendarDate, pageFrame: DayFrame, coordinates: HorizonCoordinates) -> [WeekDay] {
    let key = Key(start: start, pageFrame: pageFrame, coordinates: coordinates)
    if self.key == key { return days }
    let calendar = Calendar.current
    let built = (0..<7).map { offset in
      let date = start.adding(days: offset)
      let day = Day.on(date, coordinates, calendar: calendar)
      let midday = noon(of: date, calendar: calendar)
      return WeekDay(
        date: date,
        day: day,
        next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
        extent: pageFrame.interval(of: day, coordinates),
        weekday: midday?.formatted(.dateTime.weekday(.abbreviated)) ?? "",
        number: midday?.formatted(.dateTime.day()) ?? "",
        name: midday?.formatted(.dateTime.weekday(.wide).month(.wide).day()) ?? "")
    }
    self.key = key
    days = built
    return built
  }
}

/// The week's days named over their columns, today's number in red, each a
/// button that opens the day on its own page.
private struct WeekHeader: View {
  let week: [WeekDay]
  let today: CalendarDate
  let onOpen: (CalendarDate) -> Void

  var body: some View {
    HStack(spacing: 0) {
      // Over the gutter.
      Color.clear
        .frame(width: WeekPage.gutterWidth)
      ForEach(week) { day in
        let isToday = day.date == today
        Button {
          onOpen(day.date)
        } label: {
          VStack(spacing: 2) {
            Text(day.weekday)
              .font(.caption2)
              .foregroundStyle(.secondary)
            Text(day.number)
              .font(.callout.weight(isToday ? .bold : .medium).monospacedDigit())
              .foregroundStyle(isToday ? Color.white : Color.primary)
              .frame(minWidth: 26, minHeight: 26)
              .background {
                if isToday { Circle().fill(.red) }
              }
          }
          .lineLimit(1)
          .minimumScaleFactor(0.7)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isToday ? "Today, \(day.name)" : day.name)
        .accessibilityHint("Shows the day on its own")
      }
    }
    // Two lines in a fixed height, so they stop growing at sizes past what
    // it holds, as the bar's do.
    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    .background(.background)
    .overlay(alignment: .bottom) {
      Rectangle()
        .fill(Color.secondary.opacity(0.3))
        .frame(height: 0.5)
        .accessibilityHidden(true)
    }
  }
}

/// The gutter beside a week's columns: one day's crossings and hours,
/// labelled as a day's page labels them, without the rules, which each
/// column draws across itself at its own day's times.
private struct WeekGutter: View {
  let model: DayTimeline.Model
  let hourHeight: CGFloat

  @Environment(\.displayScale) private var displayScale

  var body: some View {
    let lines = DayTimeline.shownLines(of: model, hourHeight: hourHeight, displayScale: displayScale)
    ZStack(alignment: .topLeading) {
      ForEach(lines) { line in
        GutterLabel(line: line, minimumScaleFactor: 0.7)
          .frame(width: WeekPage.gutterWidth - 6, height: DayTimeline.labelHeight, alignment: .trailing)
          .offset(
            y: DayTimeline.y(line.instant, in: model.extent, hourHeight: hourHeight, displayScale: displayScale)
              - DayTimeline.labelHeight / 2)
      }
    }
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .frame(height: DayTimeline.height(of: model.extent, hourHeight: hourHeight), alignment: .top)
  }
}

/// A day of the week, as a narrow timeline of its own, from a model built as
/// a day's page builds its own.
private struct WeekColumn: View {
  let day: WeekDay
  let coordinates: HorizonCoordinates
  let now: Date
  let metrics: PageMetrics
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @Environment(\.displayScale) private var displayScale
  @State private var models = TimelineModelCache()

  var body: some View {
    let model = models.model(
      day: day.day, next: day.next, extent: day.extent, coordinates: coordinates, store: store)
    TimelineColumn(
      model: model,
      lines: DayTimeline.shownLines(of: model, hourHeight: metrics.hourHeight, displayScale: displayScale),
      now: now,
      // Only in the day's own span: across seven columns, a line in the
      // ends of the days either side would read as now on two days.
      nowSpan: model.span,
      overhang: metrics.overhang,
      hourHeight: metrics.hourHeight,
      leading: 0,
      isCompact: true,
      onSelect: onSelect
    )
  }
}

/// How the daylight changes over the week, from its first day's to its
/// last's, e.g. `10h 41m to 10h 21m of daylight`.
private struct WeekDaylightSummary: View {
  let first: Day
  let last: Day

  var body: some View {
    Group {
      switch (first, last) {
      case (.sun(let a), .sun(let b)):
        let from = Duration.seconds(a.sunset.timeIntervalSince(a.sunrise))
        let to = Duration.seconds(b.sunset.timeIntervalSince(b.sunrise))
        Text("\(Self.narrow(from)) to \(Self.narrow(to)) of daylight")
          .accessibilityLabel("From \(Self.wide(from)) to \(Self.wide(to)) of daylight")
      case (.midnight, .midnight):
        Text("No sunrise or sunset")
          .accessibilityLabel(
            "The sun doesn’t cross the horizon here this week, so its days run midnight to midnight.")
      default:
        Text("Some days without sunrise or sunset")
          .accessibilityLabel(
            "The sun doesn’t cross the horizon here on some days this week, which run midnight to midnight.")
      }
    }
    .font(.subheadline)
    .foregroundStyle(.secondary)
    .lineLimit(1)
  }

  private static func narrow(_ duration: Duration) -> String {
    duration.formatted(.units(allowed: [.hours, .minutes], width: .narrow))
  }

  private static func wide(_ duration: Duration) -> String {
    duration.formatted(.units(allowed: [.hours, .minutes], width: .wide))
  }
}
