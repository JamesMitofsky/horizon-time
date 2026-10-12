import EventKit
import HorizonTimeKit
import SwiftUI

/// One day at a time, from the middle of one night to the middle of the
/// next, paged sideways with a swipe.
struct DayScreen: View {
  let coordinates: HorizonCoordinates

  @Environment(CalendarStore.self) private var store
  @State private var selection: EventSelection?
  /// What holds still as the days page past, which Settings changes.
  @AppStorage(DayAlignment.defaultsKey) private var alignment: DayAlignment = .utc
  /// The stretch of time every page lays out. Worked out when the place or
  /// the alignment changes rather than with the pager, which is made anew
  /// every minute.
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
        } else {
          // Something that appears, so the change below runs on it.
          Color.clear
        }
      }
      .onChange(of: coordinates, initial: true) { updatePageFrame() }
      .onChange(of: alignment) { updatePageFrame() }
    }
    .sheet(item: $selection) { selection in
      EventDetail(event: selection.event)
        .ignoresSafeArea()
    }
  }

  private func updatePageFrame() {
    let today = Day.date(containing: .now, coordinates, calendar: .current)
    pageFrame = DayFrame.around(today, coordinates, calendar: .current, alignment: alignment)
  }
}

/// The days side by side in a paging scroll view, so a swipe drags the next
/// day in under the finger and lets it settle, and the rollover slides it in.
///
/// Every page lays out the same length of time, at the same offset from its
/// anchor (`DayFrame`), and all of them sit in one vertical scroll view.
/// Aligned by UTC, each frame is a day on from the one before's, so a time
/// of day stays at the same height while the days page past it, during the
/// swipe as well as after, and only the sun's crossings and the shading
/// between them move. Aligned by Horizon Time, sunrise stays put instead,
/// and the clock moves. The day in view is named, with its daylight,
/// in the navigation bar, which stays put while the timeline scrolls.
///
/// The pages run ten years either side of the day the screen opened on
/// rather than without end. A lazy stack builds only the pages near the one
/// in view, so the span costs nothing until it's paged through, and a fixed
/// one never has to grow at its leading edge, which would shift the content
/// under a scroll view that's moving.
///
/// The scroll views themselves, and the pinch that zooms them, are in
/// `TimelinePages`, whose state changes every frame of a pinch; the bar's
/// title and daylight here are worked out only when the day changes.
private struct DayPager: View {
  let today: CalendarDate
  /// The stretch of time every page lays out, a day on from one to the next.
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  /// The device's appearance, which the navigation bar and the timeline
  /// below are both drawn in.
  @Environment(\.colorScheme) private var colorScheme
  @State private var dates: DateSpan
  /// The day in view. While that's today it moves on with the rollover, and
  /// otherwise it stays put.
  @State private var position: CalendarDate?
  /// How many times the Today button has asked the pages to scroll back to
  /// where they opened. The pages act on each change.
  @State private var openingRequests = 0

  private static let reach = 3653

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

    TimelinePages(
      today: today,
      pageFrame: pageFrame,
      coordinates: coordinates,
      now: now,
      dates: dates,
      position: $position,
      openingRequests: openingRequests,
      onSelect: onSelect
    )
    .onChange(of: today) { old, new in
      if position == old { move(to: new) }
    }
    .navigationTitle(title(shown, calendar: calendar))
    .navigationBarTitleDisplayMode(.inline)
    // The title below takes its place, so the bar doesn't also draw it.
    .toolbar(removing: .title)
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
      //
      // At the bar's leading edge rather than as its principal item. The
      // bar sizes a principal item to its content however wide a frame it
      // asks for, and centres it where it fits, so it sat centred on today
      // and was pushed to the leading edge only on days the Today button
      // showed.
      ToolbarItem(placement: .topBarLeading) {
        VStack(alignment: .leading, spacing: 3) {
          Text(title(shown, calendar: calendar))
            .font(.title2.weight(.bold))
            .lineLimit(1)
            .accessibilityAddTraits(.isHeader)
          DaylightSummary(day: Day.on(shown, coordinates, calendar: calendar))
        }
        // At its own width. Each line will shrink to fit, so left to the
        // bar, which offers a leading item as little room as it takes,
        // both were cut down to a few letters.
        .fixedSize(horizontal: true, vertical: false)
        .environment(\.colorScheme, colorScheme)
        // Two lines share the bar's fixed height, so they stop growing
        // at sizes past what it holds.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
      }
      // Text on the bar, not a button, so no glass behind it.
      .sharedBackgroundHiddenWherePossible()
      ToolbarItemGroup(placement: .topBarTrailing) {
        if shown != today {
          Button("Today") {
            move(to: today)
            openingRequests += 1
          }
        }
        // Last, so it keeps the bar's trailing corner whether or not
        // Today shows beside it.
        NavigationLink {
          SettingsView()
        } label: {
          Label("Settings", systemImage: "gearshape")
        }
      }
    }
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

/// The pager's scroll views: the pages side by side, paging sideways, in one
/// vertical scroll view that a pinch zooms.
///
/// Pinching spreads the hours apart or draws them together, about the time
/// under the fingers, which stays where it is on screen. Drawn together as
/// far as they go, they still leave room for every hour's label, or fit the
/// whole frame on screen where that's taller. The height an hour is left at
/// is kept between launches.
///
/// Each frame of a pinch sets the new hour height and the scroll position
/// that keeps the time under the fingers put in one change of state, so
/// the pages are laid out once, at the new height and in the new place.
/// The position is the one the pinch began at plus however far the time
/// under the fingers has moved down the page since: its hours from the
/// top, times the change in an hour's height.
private struct TimelinePages: View {
  let today: CalendarDate
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  let dates: DateSpan
  @Binding var position: CalendarDate?
  /// Scrolls back to where the pages opened on each change.
  let openingRequests: Int
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  /// How tall an hour is, as the last pinch left it.
  @AppStorage("timelineHourHeight") private var savedHourHeight = Double(DayTimeline.defaultHourHeight)
  /// The pinch under way, if there is one, which is saved when it ends.
  @State private var pinch: Pinch?
  /// Whether fingers are pinching. Unlike `onEnded`, it goes back to false
  /// when the system cancels the gesture too, so a pinch never sticks.
  @GestureState private var isPinching = false
  /// Where the vertical scroll view is. Set outright to open on today, to
  /// go back there, and on every frame of a pinch.
  @State private var vertical = ScrollPosition()
  @State private var scrollMetrics = ScrollMetrics()

  /// A few points a minute: the most an hour spreads to.
  private static let greatestHourHeight: CGFloat = 240

  /// A pinch under way: how tall an hour was when it began and is now, the
  /// time it zooms about, the time under the fingers when it began, in
  /// hours from the top of the frame, and where the content was at the top
  /// of the screen when it began.
  private struct Pinch {
    let startingHourHeight: CGFloat
    let hours: CGFloat
    let startingTop: CGFloat
    var hourHeight: CGFloat
  }

  /// Where the vertical scroll view is, as the last scroll left it: the
  /// content's position at the top of the screen, below the navigation bar.
  /// That's the content offset plus the bar's inset, since the offset
  /// counts from under the bar, and it's the position `scrollTo(y:)` takes,
  /// which counts from the content's top. Scrolling moves it every frame,
  /// so it's kept out of SwiftUI's state, where each move would lay the
  /// pages out again, and read only when a pinch or a zoom action begins.
  private final class ScrollMetrics {
    var visibleTop: CGFloat = 0
  }

  var body: some View {
    let calendar = Calendar.current

    GeometryReader { viewport in
      let hourHeights = hourHeights(fitting: viewport.size.height)
      let hourHeight = clamped(pinch?.hourHeight ?? CGFloat(savedHourHeight), to: hourHeights)
      let pageHeight = DayTimeline.height(spanning: pageFrame.duration, hourHeight: hourHeight)
      ScrollView(.vertical) {
        ScrollView(.horizontal) {
          LazyHStack(spacing: 0) {
            ForEach(dates, id: \.self) { date in
              let day = Day.on(date, coordinates, calendar: calendar)
              DayPage(
                day: day,
                next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
                extent: pageFrame.interval(of: day, coordinates),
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
      }
      .scrollPosition($vertical)
      .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.y + $0.contentInsets.top } action: { _, top in
        scrollMetrics.visibleTop = top
      }
      // While a pinch keeps its time under the fingers, the fingers don't
      // also drag the pages.
      .scrollDisabled(pinch != nil)
      // On the scroll view rather than the pages in it, which lose their
      // touches, and so the pinch, once the scroll view starts to pan.
      .simultaneousGesture(zoom(from: hourHeight, within: hourHeights))
      .onChange(of: isPinching) { _, pinching in
        guard !pinching, let pinch else { return }
        savedHourHeight = Double(pinch.hourHeight)
        self.pinch = nil
      }
      .accessibilityZoomAction { action in
        let factor: CGFloat = action.direction == .zoomIn ? 1.5 : 1 / 1.5
        zoom(to: clamped(hourHeight * factor, to: hourHeights), from: hourHeight, about: 0)
      }
      // Overscroll at either end shows each page's first or last band of
      // shading running on, so what's behind the scroll view shows only
      // where that band is day: day's own colour, like the timeline.
      .background {
        Rectangle().fill(DayTimeline.tint(.day))
      }
      .onAppear {
        vertical.scrollTo(y: opening(viewportHeight: viewport.size.height, hourHeight: hourHeight))
      }
      .onChange(of: openingRequests) {
        withAnimation {
          vertical.scrollTo(y: opening(viewportHeight: viewport.size.height, hourHeight: hourHeight))
        }
      }
      // A new alignment moves every time on the pages, so the place they
      // were scrolled to no longer shows what it did: open them afresh.
      .onChange(of: pageFrame) {
        vertical.scrollTo(y: opening(viewportHeight: viewport.size.height, hourHeight: hourHeight))
      }
    }
  }

  /// Where to open the pages, or go back to: where today begins at
  /// the top of the screen, or half a screen above now, but never above
  /// where today begins. So the end of the day before comes into view only
  /// by scrolling to it, and paging to other days leaves the clock where
  /// this put it.
  private func opening(viewportHeight: CGFloat, hourHeight: CGFloat) -> CGFloat {
    let day = Day.on(today, coordinates, calendar: .current)
    let extent = pageFrame.interval(of: day, coordinates)
    let span = day.timeline(next: Day.on(today.adding(days: 1), coordinates, calendar: .current), coordinates)
    // Less the inset left for the first line's label.
    let start = DayTimeline.y(span.start, in: extent, hourHeight: hourHeight) - DayTimeline.edgeInset
    let top =
      span.start <= now && now < span.end
      ? max(start, DayTimeline.y(now, in: extent, hourHeight: hourHeight) - viewportHeight / 2) : start
    return max(0, top)
  }

  /// Pinching about the time under the fingers, which stays put on screen
  /// while the hours spread apart or draw together around it. `hourHeight`
  /// is how tall an hour is until the pinch begins.
  private func zoom(from hourHeight: CGFloat, within hourHeights: ClosedRange<CGFloat>) -> some Gesture {
    MagnifyGesture()
      .updating($isPinching) { _, pinching, _ in pinching = true }
      .onChanged { value in
        var current =
          pinch
          ?? Pinch(
            startingHourHeight: hourHeight,
            hours: (scrollMetrics.visibleTop + value.startLocation.y - DayTimeline.edgeInset) / hourHeight,
            startingTop: scrollMetrics.visibleTop,
            hourHeight: hourHeight)
        current.hourHeight = clamped(current.startingHourHeight * value.magnification, to: hourHeights)
        pinch = current
        vertical.scrollTo(
          y: current.startingTop + current.hours * (current.hourHeight - current.startingHourHeight))
      }
  }

  /// Sets an hour's height to `hourHeight` from `from`, keeping the time
  /// `depth` points below the top of the screen where it is.
  private func zoom(to hourHeight: CGFloat, from: CGFloat, about depth: CGFloat) {
    let hours = (scrollMetrics.visibleTop + depth - DayTimeline.edgeInset) / from
    savedHourHeight = Double(hourHeight)
    vertical.scrollTo(y: scrollMetrics.visibleTop + hours * (hourHeight - from))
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

/// A day's timeline, from a model worked out again whenever the day, the
/// place, the calendars shown, or the store change, and laid out again at
/// every hour height without touching any of them. The timeline lays out
/// the frame every page shares, `extent`, which holds its span and the ends
/// of the days either side.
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
  @State private var models = ModelCache()

  private struct ModelKey: Hashable {
    let day: Day
    let extent: DateInterval
    let coordinates: HorizonCoordinates
    let revision: Int
    let hidden: HiddenCalendars
  }

  /// The model for the last key, so each layout at a new hour height takes
  /// the one already built, and the first layout for a new key builds it
  /// there and then rather than a frame later, which would show the page
  /// blank for that frame as it slides in. A plain object, which SwiftUI
  /// doesn't watch, so filling it isn't a change of state during layout.
  private final class ModelCache {
    private var key: ModelKey?
    private var model: DayTimeline.Model?

    func model(for key: ModelKey, build: () -> DayTimeline.Model) -> DayTimeline.Model {
      if let model, self.key == key { return model }
      let built = build()
      self.key = key
      model = built
      return built
    }
  }

  var body: some View {
    let key = ModelKey(
      day: day, extent: extent, coordinates: coordinates, revision: store.revision, hidden: store.hidden)
    let model = models.model(for: key) {
      DayTimeline.Model(
        day: day, next: next, extent: extent, coordinates: coordinates,
        // A zero-length event at the top still belongs here.
        events: store.events(in: extent).filter {
          ($0.startDate < extent.end && $0.endDate > extent.start) || $0.startDate == extent.start
        })
    }
    DayTimeline(model: model, now: now, overhang: overhang, hourHeight: hourHeight, onSelect: onSelect)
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
    .font(.subheadline)
    .foregroundStyle(.secondary)
    .lineLimit(1)
  }
}

/// A clock time in the device's zone, e.g. `7:52`.
func clockTime(_ date: Date) -> String {
  date.formatted(date: .omitted, time: .shortened)
}

extension EKEvent {
  var objectIdentifier: ObjectIdentifier { ObjectIdentifier(self) }
}

extension ToolbarContent {
  /// Without the glass that iOS 26 puts behind a bar's items, which reads as
  /// a button. Earlier versions draw none.
  @ToolbarContentBuilder
  func sharedBackgroundHiddenWherePossible() -> some ToolbarContent {
    if #available(iOS 26, *) {
      sharedBackgroundVisibility(.hidden)
    } else {
      self
    }
  }
}
