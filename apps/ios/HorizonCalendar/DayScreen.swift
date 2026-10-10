import EventKit
import HorizonTimeKit
import SwiftUI

/// One day at a time, sunrise to sunrise, paged sideways with a swipe or
/// stepped with the arrows.
struct DayScreen: View {
  let coordinates: HorizonCoordinates

  @Environment(CalendarStore.self) private var store
  @State private var showingCalendars = false
  @State private var selection: EventSelection?
  /// The stretch of time every page lays out. Worked out when the place
  /// changes rather than with the pager, which is made anew every minute.
  @State private var pageFrame: DayFrame?

  var body: some View {
    NavigationStack {
      TimelineView(.everyMinute) { context in
        let now = context.date
        // The current day, which rolls over an hour before sunrise, or an
        // hour before an earlier event, rather than at midnight.
        let today = Day.date(onTimelineAt: now, coordinates, calendar: .current) {
          store.timedEventStarts(in: $0)
        }
        if let pageFrame {
          DayPager(
            today: today,
            pageFrame: pageFrame,
            coordinates: coordinates,
            now: now,
            onSelect: { selection = EventSelection(event: $0) }
          )
          .toolbar {
            ToolbarItem(placement: .topBarLeading) {
              Button("Calendars", systemImage: "calendar") { showingCalendars = true }
            }
          }
        } else {
          // Something that appears, so the change below runs on it.
          Color.clear
        }
      }
      .onChange(of: coordinates, initial: true) { _, coordinates in
        let today = Day.date(containing: .now, coordinates, calendar: .current)
        pageFrame = DayFrame.around(today, coordinates, calendar: .current)
      }
    }
    .sheet(isPresented: $showingCalendars) {
      CalendarPicker()
    }
    .sheet(item: $selection) { selection in
      EventDetail(event: selection.event)
        .ignoresSafeArea()
    }
  }
}

/// The days side by side in a paging scroll view, so a swipe drags the next
/// day in under the finger and lets it settle, and the arrows slide it in.
///
/// Every page lays out the same frame of time, a day on from the one
/// before's (`DayFrame`), and all of them sit in one vertical scroll view.
/// So a time of day stays at the same height while the days page past it,
/// during the swipe as well as after, and only the sun's crossings and the
/// shading between them move. Each page's header stays pinned to the top.
///
/// The pages run ten years either side of the day the screen opened on
/// rather than without end. A lazy stack builds only the pages near the one
/// in view, so the span costs nothing until it's paged through, and a fixed
/// one never has to grow at its leading edge, which would shift the content
/// under a scroll view that's moving.
private struct DayPager: View {
  let today: CalendarDate
  /// The stretch of time every page lays out, a day on from one to the next.
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var dates: DateSpan
  /// The day in view. While that's today it moves on with the rollover, and
  /// otherwise it stays put.
  @State private var position: CalendarDate?
  /// Room at the top of every page for its pinned header, the same on each
  /// so the timelines below stay level. The all-day strip, when there is
  /// one, overlaps the first of the timeline, which is the end of the day
  /// before.
  @ScaledMetric(relativeTo: .footnote) private var headerRoom: CGFloat = 34

  private static let reach = 3653
  private static let anchorID = "pager-opening"

  init(
    today: CalendarDate, pageFrame: DayFrame, coordinates: HorizonCoordinates, now: Date,
    onSelect: @escaping (EKEvent) -> Void
  ) {
    self.today = today
    self.pageFrame = pageFrame
    self.coordinates = coordinates
    self.now = now
    self.onSelect = onSelect
    // Only read when the pager is first made: SwiftUI keeps the state from
    // then on, and a later `today` moves `position` instead. Starting on a
    // page, rather than setting it once the pager appears, means the first
    // frame isn't the far end of the span.
    _dates = State(
      initialValue: DateSpan(start: today.adding(days: -Self.reach), count: 2 * Self.reach + 1))
    _position = State(initialValue: today)
  }

  var body: some View {
    let calendar = Calendar.current
    let shown = position ?? today
    let pageHeight = headerRoom + DayTimeline.height(of: pageFrame.interval(on: today, coordinates))

    GeometryReader { viewport in
      ScrollViewReader { proxy in
        ScrollView(.vertical) {
          ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
              ForEach(dates, id: \.self) { date in
                DayPage(
                  day: Day.on(date, coordinates, calendar: calendar),
                  next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
                  extent: pageFrame.interval(on: date, coordinates),
                  headerRoom: headerRoom,
                  coordinates: coordinates,
                  now: now,
                  onSelect: onSelect
                )
                .containerRelativeFrame(.horizontal)
              }
            }
            .scrollTargetLayout()
          }
          .scrollTargetBehavior(.paging)
          .scrollPosition(id: $position)
          .scrollIndicators(.hidden)
          .frame(height: pageHeight)
          .overlay(alignment: .topLeading) { opening(viewportHeight: viewport.size.height) }
        }
        // Overscroll shows what's behind the scroll view: above the headers,
        // the screen's own background, and below the timelines, light like
        // them.
        .background {
          VStack(spacing: 0) {
            Rectangle().fill(.background)
            Rectangle().fill(.background).environment(\.colorScheme, .light)
          }
        }
        .onAppear { proxy.scrollTo(Self.anchorID, anchor: .top) }
        .onChange(of: today) { old, new in
          if position == old { move(to: new) }
        }
        .navigationTitle(title(shown, calendar: calendar))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItemGroup(placement: .topBarTrailing) {
            if shown != today {
              Button("Today") {
                move(to: today)
                withAnimation { proxy.scrollTo(Self.anchorID, anchor: .top) }
              }
            }
            Button("Previous Day", systemImage: "chevron.left") { move(to: shown.adding(days: -1)) }
            Button("Next Day", systemImage: "chevron.right") { move(to: shown.adding(days: 1)) }
          }
        }
      }
    }
    // The pinned headers measure how far they've scrolled against this,
    // whose top is the top of what's visible: inside the safe area, below
    // the navigation bar, as the reader is laid out.
    .coordinateSpace(.named(Self.viewportSpace))
  }

  static let viewportSpace = "pager-viewport"

  /// An invisible point to bring to the top of the screen when the pager
  /// opens or goes back to today: where today begins, or half a screen above
  /// now, but never above where today begins. So the night before comes
  /// into view only by scrolling to it, and paging to other days leaves the
  /// clock where this put it. Laid out with padding rather than an offset,
  /// which scrolling wouldn't see.
  private func opening(viewportHeight: CGFloat) -> some View {
    let extent = pageFrame.interval(on: today, coordinates)
    let span = Day.on(today, coordinates, calendar: .current).timeline(
      next: Day.on(today.adding(days: 1), coordinates, calendar: .current), coordinates
    ) { store.timedEventStarts(in: $0) }
    // The header covers the room above the timeline, so a point that far
    // down the page lands just under it. Less the inset left for the first
    // line's label.
    let start = DayTimeline.y(span.start, in: extent) - DayTimeline.edgeInset
    let top =
      span.start <= now && now < span.end
      ? max(start, headerRoom + DayTimeline.y(now, in: extent) - viewportHeight / 2) : start
    return Color.clear
      .frame(width: 1, height: 1)
      .id(Self.anchorID)
      .padding(.top, max(0, top))
  }

  /// Pages to `target`, sliding it in when it's next to the day in view.
  /// Further away it's shown at once: animating there would build and slide
  /// past every page between.
  private func move(to target: CalendarDate) {
    guard dates.contains(target) else { return }
    let current = position ?? today
    if target == current.adding(days: 1) || target == current.adding(days: -1) {
      withAnimation { position = target }
    } else {
      position = target
    }
  }

  private func title(_ date: CalendarDate, calendar: Calendar) -> String {
    var noon = date.components()
    noon.hour = 12
    guard let day = calendar.date(from: noon) else { return "" }
    return day.formatted(.dateTime.weekday(.wide).month(.wide).day())
  }
}

/// Consecutive dates, each worked out when it's asked for, so a span of
/// years costs nothing to make.
private struct DateSpan: RandomAccessCollection {
  let start: CalendarDate
  let count: Int

  var startIndex: Int { 0 }
  var endIndex: Int { count }

  subscript(offset: Int) -> CalendarDate {
    start.adding(days: offset)
  }

  func contains(_ date: CalendarDate) -> Bool {
    start <= date && date < start.adding(days: count)
  }
}

struct EventSelection: Identifiable {
  let event: EKEvent
  var id: ObjectIdentifier { ObjectIdentifier(event) }
}

/// A day's header, all-day events and timeline, with its events and the
/// span of its timeline worked out again whenever the day, the calendars
/// shown, or the store change. Early events on this day and the next move
/// where the timeline starts and ends, so the span depends on them too.
/// The timeline lays out the frame every page shares, `extent`, which holds
/// its span and the ends of the days either side.
///
/// The header and all-day strip stay at the top of what's visible while
/// the timeline scrolls under them, and page sideways with the rest.
private struct DayPage: View {
  let day: Day
  /// The page after this one, whose top is where this one's timeline ends.
  let next: Day
  let extent: DateInterval
  let headerRoom: CGFloat
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var contents: Contents?

  private struct FetchKey: Hashable {
    let day: Day
    let next: Day
    let extent: DateInterval
    let revision: Int
    let hidden: HiddenCalendars
  }

  private struct Contents {
    let key: FetchKey
    let span: DateInterval
    /// All-day events on the day, and timed ones in its extent.
    let allDay: [EKEvent]
    let timed: [EKEvent]
  }

  var body: some View {
    let key = FetchKey(day: day, next: next, extent: extent, revision: store.revision, hidden: store.hidden)
    // Until the fetch for this key has run, the span without events, rather
    // than another day's.
    let current = contents.flatMap { $0.key == key ? $0 : nil }
    DayTimeline(
      day: day,
      span: current?.span ?? day.timeline(next: next, coordinates) { _ in [] },
      extent: extent,
      events: current?.timed ?? [],
      coordinates: coordinates,
      now: now,
      onSelect: onSelect
    )
    .padding(.top, headerRoom)
    .overlay(alignment: .top) {
      GeometryReader { geometry in
        // Held at the top of what's visible however far the page has
        // scrolled down. Pulled down past the top, it comes with the page,
        // which the horizontal scroll view would otherwise clip it out of.
        let scrolled = -geometry.frame(in: .named(DayPager.viewportSpace)).minY
        VStack(spacing: 0) {
          VStack(spacing: 0) {
            header
            if let allDay = current?.allDay, !allDay.isEmpty {
              AllDayStrip(events: allDay, onSelect: onSelect)
            }
          }
          .frame(maxWidth: .infinity, minHeight: headerRoom)
          Divider()
        }
        .background(.background)
        .offset(y: max(0, scrolled))
      }
    }
    .onChange(of: key, initial: true) { _, key in
      contents = fetch(key)
    }
  }

  private func fetch(_ key: FetchKey) -> Contents {
    let span = day.timeline(next: next, coordinates) { store.timedEventStarts(in: $0) }
    // All-day events still go by the day itself: which dates' they are
    // doesn't change with the timeline's lead.
    let hull = DateInterval(
      start: min(extent.start, day.interval.start), end: max(extent.end, day.interval.end))
    let events = store.events(in: hull)
    func overlaps(_ event: EKEvent, _ interval: DateInterval) -> Bool {
      event.startDate < interval.end && event.endDate > interval.start
    }
    return Contents(
      key: key,
      span: span,
      allDay: events.filter { $0.isAllDay && overlaps($0, day.interval) },
      // A zero-length event at the top still belongs here.
      timed: events.filter {
        !$0.isAllDay && (overlaps($0, extent) || $0.startDate == extent.start)
      }
    )
  }

  @ViewBuilder private var header: some View {
    switch day {
    case .sun(let cycle):
      HStack(spacing: 16) {
        Label(clockTime(cycle.sunrise), systemImage: "sunrise")
        Label(clockTime(cycle.sunset), systemImage: "sunset")
        Spacer()
        Label(clockTime(cycle.nextSunrise), systemImage: "sunrise")
          .foregroundStyle(.tertiary)
      }
      .font(.footnote.monospacedDigit())
      .foregroundStyle(.secondary)
      .padding(.horizontal)
      .padding(.vertical, 8)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(
        "Sunrise \(clockTime(cycle.sunrise)), sunset \(clockTime(cycle.sunset)), next sunrise \(clockTime(cycle.nextSunrise))"
      )
    case .midnight:
      Label(
        "The sun doesn’t cross the horizon here today, so this day runs midnight to midnight.",
        systemImage: "sun.horizon"
      )
      .font(.footnote)
      .foregroundStyle(.secondary)
      .padding(.horizontal)
      .padding(.vertical, 8)
    }
  }
}

private struct AllDayStrip: View {
  let events: [EKEvent]
  let onSelect: (EKEvent) -> Void

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) {
        ForEach(events, id: \.objectIdentifier) { event in
          Button {
            onSelect(event)
          } label: {
            Text(event.title ?? "")
              .font(.caption.weight(.semibold))
              .lineLimit(1)
              .padding(.horizontal, 8)
              .padding(.vertical, 4)
              .background(event.calendar.color.opacity(0.2), in: .capsule)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(.horizontal)
      .padding(.bottom, 8)
    }
    // Events that fit leave the strip with nothing to scroll, so a swipe
    // across it pages the day instead of rubber-banding the strip.
    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
  }
}

/// A clock time in the device's zone, e.g. `7:52`.
func clockTime(_ date: Date) -> String {
  date.formatted(date: .omitted, time: .shortened)
}

extension EKEvent {
  var objectIdentifier: ObjectIdentifier { ObjectIdentifier(self) }
}
