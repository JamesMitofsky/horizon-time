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
/// shading between them move. The day in view is named, with its daylight,
/// in the navigation bar, which stays put while the timeline scrolls.
///
/// The pages run ten years either side of the day the screen opened on
/// rather than without end. A lazy stack builds only the pages near the one
/// in view, so the span costs nothing until it's paged through, and a fixed
/// one never has to grow at its leading edge, which would shift the content
/// under a scroll view that's moving.
///
/// Pinching spreads the hours apart or draws them together, about the time
/// under the fingers, which stays where it is on screen. Drawn together as
/// far as they go, they still leave room for every hour's label, or fit the
/// whole frame on screen where that's taller. The height an
/// hour is left at is kept between launches.
private struct DayPager: View {
  let today: CalendarDate
  /// The stretch of time every page lays out, a day on from one to the next.
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  /// The device's appearance, which the navigation bar is drawn in. The
  /// timeline below keeps its own.
  @Environment(\.colorScheme) private var colorScheme
  @State private var dates: DateSpan
  /// The day in view. While that's today it moves on with the rollover, and
  /// otherwise it stays put.
  @State private var position: CalendarDate?
  /// How tall an hour is, as the last pinch left it.
  @AppStorage("timelineHourHeight") private var savedHourHeight = Double(DayTimeline.defaultHourHeight)
  /// The pinch under way, if there is one, which is saved when it ends.
  @State private var pinch: Pinch?
  /// Where `pinchAnchor` is. Left where the last pinch put it rather than
  /// reset when the pinch ends, so ending one doesn't move the pages.
  @State private var pinchAnchorTop: CGFloat = 0
  /// Whether fingers are pinching. Unlike `onEnded`, it goes back to false
  /// when the system cancels the gesture too, so a pinch never sticks.
  @GestureState private var isPinching = false
  @State private var scrollMetrics = ScrollMetrics()

  private static let reach = 3653
  private static let anchorID = "pager-opening"
  private static let pinchAnchorID = "pager-pinch"
  /// The pages' own coordinate space, from their top, which scrolling
  /// doesn't move. Read inside `onGeometryChange`'s transform, which runs
  /// off the main actor, so it can't be main-actor-isolated like the rest
  /// of the view's statics.
  private nonisolated static let pagesSpace = "pager-pages"
  /// A few points a minute: the most an hour spreads to.
  private static let greatestHourHeight: CGFloat = 240

  /// A pinch under way: how tall an hour was when it began and is now, and
  /// what it zooms about, the time under the fingers when it began, in hours
  /// from the top of the frame, which is kept as far below the top of the
  /// screen as the fingers were.
  private struct Pinch {
    let startingHourHeight: CGFloat
    let hours: CGFloat
    let depth: CGFloat
    var hourHeight: CGFloat
  }

  /// Where the top of the pages is on screen. Scrolling moves it every frame,
  /// so it's kept out of SwiftUI's state, where each move would draw the
  /// pager again, and read only when a pinch begins.
  private final class ScrollMetrics {
    var pagesTop: CGFloat = 0
  }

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

    GeometryReader { viewport in
      let hourHeights = hourHeights(fitting: viewport.size.height)
      let hourHeight = clamped(pinch?.hourHeight ?? CGFloat(savedHourHeight), to: hourHeights)
      let pageHeight = DayTimeline.height(of: pageFrame.interval(on: today, coordinates), hourHeight: hourHeight)
      ScrollViewReader { proxy in
        ScrollView(.vertical) {
          ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
              ForEach(dates, id: \.self) { date in
                DayPage(
                  day: Day.on(date, coordinates, calendar: calendar),
                  next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
                  extent: pageFrame.interval(on: date, coordinates),
                  coordinates: coordinates,
                  now: now,
                  // Deeper than anything beyond either end of the
                  // timelines can be: the safe areas, and a pull past the
                  // end, which never reaches a screen's height.
                  overhang: viewport.size.height + viewport.safeAreaInsets.top
                    + viewport.safeAreaInsets.bottom,
                  hourHeight: hourHeight,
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
          // Each page's shading runs on above and below it, under the
          // home indicator and into a pull past either end, which clipping
          // to the pages' height would cut off. Sideways the pages fill the
          // screen, so nothing else shows.
          .scrollClipDisabled()
          .frame(height: pageHeight)
          .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: {
            scrollMetrics.pagesTop = $0
          }
          .overlay(alignment: .topLeading) {
            opening(viewportHeight: viewport.size.height, hourHeight: hourHeight)
          }
          .overlay(alignment: .topLeading) { pinchAnchor(proxy: proxy) }
          .coordinateSpace(.named(Self.pagesSpace))
        }
        // While a pinch keeps its time under the fingers, the fingers don't
        // also drag the pages.
        .scrollDisabled(pinch != nil)
        // On the scroll view rather than the pages in it, which lose their
        // touches, and so the pinch, once the scroll view starts to pan.
        .simultaneousGesture(
          zoom(
            from: hourHeight, within: hourHeights,
            screenTop: viewport.frame(in: .global).minY)
        )
        .onChange(of: isPinching) { _, pinching in
          guard !pinching, let pinch else { return }
          savedHourHeight = Double(pinch.hourHeight)
          self.pinch = nil
        }
        .accessibilityZoomAction { action in
          let factor: CGFloat = action.direction == .zoomIn ? 1.5 : 1 / 1.5
          savedHourHeight = Double(clamped(hourHeight * factor, to: hourHeights))
        }
        // Overscroll at either end shows each page's first or last band of
        // shading running on, so what's behind the scroll view shows only
        // where that band is day: light, like the timeline.
        .background {
          Rectangle().fill(.background).environment(\.colorScheme, .light)
        }
        .onAppear { proxy.scrollTo(Self.anchorID, anchor: .top) }
        .onChange(of: today) { old, new in
          if position == old { move(to: new) }
        }
        .navigationTitle(title(shown, calendar: calendar))
        .navigationBarTitleDisplayMode(.inline)
        // Solid, so the timeline doesn't show through it as it scrolls up.
        // Its appearance is named outright, and the title below takes the
        // same one, so the bar's background and the text over it can't
        // settle on different ones: left implicit, the title vanished
        // against the bar in dark mode.
        .toolbarBackground(.background, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbarColorScheme(colorScheme, for: .navigationBar)
        .toolbar {
          // Drawn in place of the inline title, larger and bolder than it,
          // over the day's daylight; navigationTitle still names the screen
          // for VoiceOver.
          ToolbarItem(placement: .principal) {
            VStack(alignment: .leading, spacing: 3) {
              Text(title(shown, calendar: calendar))
                .font(.title3.weight(.bold))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .accessibilityAddTraits(.isHeader)
              DaylightSummary(day: Day.on(shown, coordinates, calendar: calendar))
            }
            // All the room between the bar's buttons, from the leading one.
            // Sized to its text instead, the bar centres it where it fits
            // between them and pushes it aside where it doesn't, so a long
            // date, or the Today button showing, moved it from day to day.
            // Bounded, it also shrinks a long date rather than running under
            // the buttons.
            .frame(maxWidth: .infinity, alignment: .leading)
            .environment(\.colorScheme, colorScheme)
            // Two lines share the bar's fixed height, so they stop growing
            // at sizes past what it holds.
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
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
  }

  /// An invisible point to bring to the top of the screen when the pager
  /// opens or goes back to today: where today begins, or half a screen above
  /// now, but never above where today begins. So the end of the day before
  /// comes into view only by scrolling to it, and paging to other days leaves the
  /// clock where this put it. Laid out with padding rather than an offset,
  /// which scrolling wouldn't see.
  private func opening(viewportHeight: CGFloat, hourHeight: CGFloat) -> some View {
    let extent = pageFrame.interval(on: today, coordinates)
    let span = Day.on(today, coordinates, calendar: .current).timeline(
      next: Day.on(today.adding(days: 1), coordinates, calendar: .current), coordinates)
    // Less the inset left for the first line's label.
    let start = DayTimeline.y(span.start, in: extent, hourHeight: hourHeight) - DayTimeline.edgeInset
    let top =
      span.start <= now && now < span.end
      ? max(start, DayTimeline.y(now, in: extent, hourHeight: hourHeight) - viewportHeight / 2) : start
    return Color.clear
      .frame(width: 1, height: 1)
      .id(Self.anchorID)
      .padding(.top, max(0, top))
  }

  /// An invisible point that a pinch keeps at the top of the screen: as far
  /// above the time it zooms about as the fingers were below the top, at
  /// however tall an hour is now. It's there between pinches too, so it's
  /// already laid out for the first scroll of the next.
  ///
  /// It scrolls itself to the top once it's been laid out where the pinch
  /// put it, rather than the pinch scrolling to it: a change of state
  /// isn't laid out until after the gesture's handler returns, so a scroll
  /// from there found the anchor where the previous change had left it,
  /// and the pages were a step behind the fingers, catching up only on the
  /// next move. Measured in the pages' own space, so scrolling doesn't
  /// count as a move, and measured inside the padding, which is what moves
  /// the point: the padded whole starts at the top of the pages whatever
  /// the padding, so measured outside it nothing would ever change.
  private func pinchAnchor(proxy: ScrollViewProxy) -> some View {
    Color.clear
      .frame(width: 1, height: 1)
      .id(Self.pinchAnchorID)
      .onGeometryChange(for: CGFloat.self) { $0.frame(in: .named(Self.pagesSpace)).minY } action: { _ in
        guard pinch != nil else { return }
        proxy.scrollTo(Self.pinchAnchorID, anchor: .top)
      }
      .padding(.top, pinchAnchorTop)
  }

  /// Pinching about the time under the fingers, which stays put on screen
  /// while the hours spread apart or draw together around it.
  /// `screenTop` is the top of what's on screen, below the navigation bar,
  /// where the scroll view's own coordinates begin, and `hourHeight` how
  /// tall an hour is until the pinch begins. Only state changes here; the
  /// scroll that keeps the time under the fingers follows from `pinchAnchor`
  /// once that state is laid out.
  private func zoom(
    from hourHeight: CGFloat, within hourHeights: ClosedRange<CGFloat>, screenTop: CGFloat
  ) -> some Gesture {
    MagnifyGesture()
      .updating($isPinching) { _, pinching, _ in pinching = true }
      .onChanged { value in
        var current =
          pinch
          ?? Pinch(
            startingHourHeight: hourHeight,
            hours: (value.startLocation.y + screenTop - scrollMetrics.pagesTop - DayTimeline.edgeInset)
              / hourHeight,
            depth: value.startLocation.y,
            hourHeight: hourHeight)
        current.hourHeight = clamped(current.startingHourHeight * value.magnification, to: hourHeights)
        pinch = current
        pinchAnchorTop = max(0, DayTimeline.edgeInset + current.hours * current.hourHeight - current.depth)
      }
  }

  /// From an hour each label has room for, or the whole frame on screen at
  /// once in a viewport `height` tall where that's taller, as on an iPad, to
  /// a few points a minute.
  private func hourHeights(fitting height: CGFloat) -> ClosedRange<CGFloat> {
    let fitting = (height - 2 * DayTimeline.edgeInset) / CGFloat(pageFrame.duration / 3600)
    return min(max(fitting, DayTimeline.leastHourHeight), Self.greatestHourHeight)...Self.greatestHourHeight
  }

  private func clamped(_ value: CGFloat, to range: ClosedRange<CGFloat>) -> CGFloat {
    min(max(value, range.lowerBound), range.upperBound)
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

/// A day's timeline, with its events worked out again whenever the day, the
/// calendars shown, or the store change. The timeline lays out the frame
/// every page shares, `extent`, which holds its span and the ends of the
/// days either side.
private struct DayPage: View {
  let day: Day
  /// The page after this one, whose top is where this one's timeline ends.
  let next: Day
  let extent: DateInterval
  let coordinates: HorizonCoordinates
  let now: Date
  /// How far the timeline's shading runs on below it.
  let overhang: CGFloat
  let hourHeight: CGFloat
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
      hourHeight: hourHeight,
      onSelect: onSelect
    )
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
}

/// How long the sun is up on `day`, from its sunrise to its sunset, e.g.
/// `11h 32m of daylight`. The crossings themselves are on the timeline.
private struct DaylightSummary: View {
  let day: Day

  var body: some View {
    Group {
      switch day {
      case .sun(let cycle):
        let daylight = Duration.seconds(cycle.sunset.timeIntervalSince(cycle.sunrise))
        Text("\(daylight.formatted(.units(allowed: [.hours, .minutes], width: .narrow))) of daylight")
          .accessibilityLabel(
            "\(daylight.formatted(.units(allowed: [.hours, .minutes], width: .wide))) of daylight")
      case .midnight:
        Text("No sunrise or sunset")
          .accessibilityLabel(
            "The sun doesn’t cross the horizon here today, so this day runs midnight to midnight.")
      }
    }
    .font(.footnote)
    .foregroundStyle(.secondary)
    .lineLimit(1)
    .minimumScaleFactor(0.8)
  }
}

/// A clock time in the device's zone, e.g. `7:52`.
func clockTime(_ date: Date) -> String {
  date.formatted(date: .omitted, time: .shortened)
}

extension EKEvent {
  var objectIdentifier: ObjectIdentifier { ObjectIdentifier(self) }
}
