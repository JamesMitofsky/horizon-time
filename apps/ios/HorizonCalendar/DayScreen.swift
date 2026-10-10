import EventKit
import HorizonTimeKit
import SwiftUI

/// One day at a time, from the middle of one night to the middle of the
/// next, paged sideways with a swipe.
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
        // The current day, which rolls over in the middle of the night
        // rather than at midnight.
        let today = Day.date(onTimelineAt: now, coordinates, calendar: .current)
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
              Button("Calendars", systemImage: "tray") { showingCalendars = true }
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
/// day in under the finger and lets it settle, and the rollover slides it in.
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
  /// so the timelines below stay level.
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
                  // Deeper than anything below the last of the timelines
                  // can be: the bottom safe area, and a pull past the end,
                  // which never reaches a screen's height.
                  overhang: viewport.size.height + viewport.safeAreaInsets.top
                    + viewport.safeAreaInsets.bottom,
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
          // Each page's shading runs on below it, under the home indicator,
          // which clipping to the pages' height would cut off. Sideways the
          // pages fill the screen, so nothing else shows.
          .scrollClipDisabled()
          .frame(height: pageHeight)
          .overlay(alignment: .topLeading) { opening(viewportHeight: viewport.size.height) }
        }
        // Overscroll shows what's behind the scroll view: above the headers,
        // the screen's own background. Below the timelines each page's last
        // band of shading runs on, so this shows only where that's day,
        // light like the timeline.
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
        // Solid, so the timeline doesn't show through it as it scrolls up.
        .toolbarBackground(.background, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbar {
          // Drawn in place of the inline title, larger and bolder than it;
          // navigationTitle still names the screen for VoiceOver.
          ToolbarItem(placement: .principal) {
            Text(title(shown, calendar: calendar))
              .font(.title3.weight(.bold))
              .lineLimit(1)
              .minimumScaleFactor(0.8)
              .accessibilityAddTraits(.isHeader)
          }
          ToolbarItemGroup(placement: .topBarTrailing) {
            if shown != today {
              Button("Today") {
                move(to: today)
                withAnimation { proxy.scrollTo(Self.anchorID, anchor: .top) }
              }
            }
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
  /// now, but never above where today begins. So the end of the day before
  /// comes into view only by scrolling to it, and paging to other days leaves the
  /// clock where this put it. Laid out with padding rather than an offset,
  /// which scrolling wouldn't see.
  private func opening(viewportHeight: CGFloat) -> some View {
    let extent = pageFrame.interval(on: today, coordinates)
    let span = Day.on(today, coordinates, calendar: .current).timeline(
      next: Day.on(today.adding(days: 1), coordinates, calendar: .current), coordinates)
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

/// A day's header and timeline, with its events worked out again whenever
/// the day, the calendars shown, or the store change. The timeline lays out
/// the frame every page shares, `extent`, which holds its span and the ends
/// of the days either side.
///
/// The header stays at the top of what's visible while the timeline
/// scrolls under it, and pages sideways with the rest.
private struct DayPage: View {
  let day: Day
  /// The page after this one, whose top is where this one's timeline ends.
  let next: Day
  let extent: DateInterval
  let headerRoom: CGFloat
  let coordinates: HorizonCoordinates
  let now: Date
  /// How far the timeline's shading runs on below it.
  let overhang: CGFloat
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var contents: Contents?

  private struct FetchKey: Hashable {
    let day: Day
    let extent: DateInterval
    let revision: Int
    let hidden: HiddenCalendars
  }

  private struct Contents {
    let key: FetchKey
    /// The events in its extent.
    let events: [EKEvent]
  }

  var body: some View {
    let key = FetchKey(day: day, extent: extent, revision: store.revision, hidden: store.hidden)
    // Until the fetch for this key has run, no events, rather than another
    // day's.
    let current = contents.flatMap { $0.key == key ? $0 : nil }
    DayTimeline(
      day: day,
      span: day.timeline(next: next, coordinates),
      extent: extent,
      events: current?.events ?? [],
      coordinates: coordinates,
      now: now,
      overhang: overhang,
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
          header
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
    Contents(
      key: key,
      // A zero-length event at the top still belongs here.
      events: store.events(in: extent).filter {
        ($0.startDate < extent.end && $0.endDate > extent.start) || $0.startDate == extent.start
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
      }
      .font(.footnote.monospacedDigit())
      .foregroundStyle(.secondary)
      .padding(.horizontal)
      .padding(.vertical, 8)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Sunrise \(clockTime(cycle.sunrise)), sunset \(clockTime(cycle.sunset))")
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

/// A clock time in the device's zone, e.g. `7:52`.
func clockTime(_ date: Date) -> String {
  date.formatted(date: .omitted, time: .shortened)
}

extension EKEvent {
  var objectIdentifier: ObjectIdentifier { ObjectIdentifier(self) }
}
