import EventKit
import HorizonTimeKit
import SwiftUI

/// The calendar, a day, a week or a year at a time, each day running from
/// the middle of one night to the middle of the next, paged sideways with a
/// swipe.
struct DayScreen: View {
  let coordinates: HorizonCoordinates

  @Environment(CalendarStore.self) private var store
  /// The event whose details are open, nil while none is.
  @State private var selection: EKEvent?
  /// A new event being placed on the timeline by pressing and holding, or
  /// open in the new event sheet once the finger lifts.
  @State private var draft: EventDraft?
  @State private var haptics = DraftHaptics()
  /// A day at a time, a week or a year, which the bar's menu changes.
  @AppStorage(CalendarSpan.defaultsKey) private var span: CalendarSpan = .day
  /// The date paged to, carried from one span to another so switching
  /// keeps the person's place: nil while that's today, so a screen left
  /// open overnight comes back to the new one.
  @State private var focus: CalendarDate?
  /// The stretch of time every page lays out, aligned by UTC so a time of
  /// day holds still as the days page past. Worked out when the place
  /// changes rather than with the pager, which is made anew every minute.
  @State private var pageFrame: DayFrame?

  /// Enabled whenever a writable calendar exists and no event sheet is open;
  /// stays true while the finger is dragging a draft so UIKit never cancels
  /// the active gesture.
  private var canCreateOnTimeline: Bool {
    store.canCreateEvents && selection == nil && (draft == nil || draft?.isDragging == true)
  }

  var body: some View {
    NavigationStack {
      TimelineView(.everyMinute) { context in
        let now = context.date
        // The current day, which rolls over in the middle of the night
        // rather than at midnight.
        let today = Day.date(onTimelineAt: now, coordinates, calendar: .current)
        let newEventAction: ((CalendarDate) -> Void)? =
          store.canCreateEvents
          ? { date in openNewEvent(on: date, today: today, now: now) }
          : nil
        if let pageFrame {
          switch span {
          case .day:
            DayPager(
              today: today,
              opening: focus ?? today,
              pageFrame: pageFrame,
              coordinates: coordinates,
              now: now,
              draft: draft,
              canCreate: canCreateOnTimeline,
              onShow: { focus = $0 == today ? nil : $0 },
              onSelect: { event in
                guard draft == nil else { return }
                selection = event
              },
              onNewEvent: newEventAction,
              onLongPress: handleLongPress
            )
          case .week:
            WeekPager(
              today: today,
              opening: focus ?? today,
              pageFrame: pageFrame,
              coordinates: coordinates,
              now: now,
              draft: draft,
              canCreate: canCreateOnTimeline,
              onShow: { show(weekFrom: $0, today: today) },
              onOpen: { date in
                focus = date == today ? nil : date
                span = .day
              },
              onSelect: { event in
                guard draft == nil else { return }
                selection = event
              },
              onNewEvent: newEventAction,
              onLongPress: handleLongPress
            )
          case .year:
            YearPager(
              today: today,
              opening: focus ?? today,
              pageFrame: pageFrame,
              coordinates: coordinates,
              now: now,
              onShow: { show(yearOf: $0, today: today) },
              onOpen: { date in
                focus = date == today ? nil : date
                span = .day
              }
            )
          }
        } else {
          // Something that appears, so the change below runs on it.
          Color.clear
        }
      }
      .onChange(of: coordinates, initial: true) { updatePageFrame() }
    }
    .sheet(item: openEvent) { open in
      EventDetailsSheet(details: open.details, here: coordinates)
    }
    .sheet(item: settledDraft) { settled in
      NewEventSheet(
        interval: settled.interval, calendarID: store.defaultNewEventCalendar?.calendarIdentifier,
        coordinates: coordinates)
    }
  }

  /// The event whose details are open, with what they show read up front,
  /// so the sheet opens already filled in.
  private var openEvent: Binding<OpenEvent?> {
    Binding(
      get: {
        selection.map {
          OpenEvent(details: EventDetails($0, store: store, here: coordinates))
        }
      },
      set: { if $0 == nil { selection = nil } })
  }

  /// The draft once the finger has lifted, which the sheet opens for.
  private var settledDraft: Binding<EventDraft?> {
    Binding(
      get: { draft.flatMap { $0.isDragging ? nil : $0 } },
      set: { if $0 == nil { draft = nil } })
  }

  private func updatePageFrame() {
    let today = Day.date(containing: .now, coordinates, calendar: .current)
    pageFrame = DayFrame.around(today, coordinates, calendar: .current, alignment: .utc)
  }

  private func handleLongPress(
    phase: TimelineLongPress.Phase,
    date: CalendarDate,
    extent: DateInterval,
    y: CGFloat,
    hourHeight: CGFloat
  ) {
    switch phase {
    case .began:
      guard selection == nil, store.canCreateEvents else { return }
      let interval = draftInterval(at: y, in: extent, hourHeight: hourHeight)
      let color = store.defaultNewEventCalendar?.color ?? .accentColor
      haptics.began()
      draft = EventDraft.make(
        date: date,
        interval: interval,
        isDragging: true,
        color: color,
        coordinates: coordinates
      )
    case .changed:
      guard let current = draft, current.isDragging else { return }
      let interval = draftInterval(at: y, in: extent, hourHeight: hourHeight)
      guard date != current.date || interval != current.interval else { return }
      haptics.snapped()
      draft = current.moved(to: date, interval: interval, coordinates: coordinates)
    case .ended:
      guard let current = draft, current.isDragging else { return }
      draft = current.settled
    case .cancelled:
      if draft?.isDragging == true {
        draft = nil
      }
    }
  }

  /// The block held by a finger at `y`, on a quarter hour of Horizon Time:
  /// starting above the finger by `creationGrip` of its length, so the
  /// finger rests in its middle. Worked out in time rather than points,
  /// since an hour's height changes with pinching.
  private func draftInterval(at y: CGFloat, in extent: DateInterval, hourHeight: CGFloat) -> DateInterval {
    let held = DayTimeline.instant(at: y, in: extent, hourHeight: hourHeight)
    let duration = DayTimeline.creationDuration
    return SunSnap.interval(
      startingNear: held.addingTimeInterval(-duration * DayTimeline.creationGrip),
      duration: duration, in: extent, coordinates)
  }

  /// A new event from the menu: coming up shortly on today, and otherwise
  /// three hours after the date's sunrise.
  private func openNewEvent(on date: CalendarDate, today: CalendarDate, now: Date) {
    guard selection == nil, draft == nil, store.canCreateEvents else { return }
    let midnight = Calendar.current.date(from: date.components()) ?? now
    let target =
      date == today
      ? now.addingTimeInterval(SunSnap.step / 2)
      : SunCycle.on(date, coordinates)?.sunrise.addingTimeInterval(3 * 3600)
        ?? midnight.addingTimeInterval(9 * 3600)
    let start = SunSnap.nearest(target, coordinates)
    let color = store.defaultNewEventCalendar?.color ?? .accentColor
    draft = EventDraft.make(
      date: date,
      interval: DateInterval(start: start, duration: DayTimeline.creationDuration),
      isDragging: false,
      color: color,
      coordinates: coordinates
    )
  }

  /// Keeps the day paged to while its week is in view, so going from a day
  /// to its week and back returns to it; otherwise today, where the week
  /// holds it, or the week's first day.
  private func show(weekFrom start: CalendarDate, today: CalendarDate) {
    let week = start..<start.adding(days: 7)
    if week.contains(today) {
      focus = nil
    } else if let focus, week.contains(focus) {
      return
    } else {
      focus = start
    }
  }

  /// Keeps the day paged to while its year is in view, as a week does;
  /// otherwise today, where the year holds it, or the year's first day.
  private func show(yearOf start: CalendarDate, today: CalendarDate) {
    if today.year == start.year {
      focus = nil
    } else if let focus, focus.year == start.year {
      return
    } else {
      focus = start
    }
  }
}

/// How much of the calendar a page shows.
enum CalendarSpan: String, CaseIterable {
  case day
  case week
  case year

  /// Where the app keeps the person's choice.
  static let defaultsKey = "calendarSpan"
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
  let draft: EventDraft?
  let canCreate: Bool
  /// Told the day in view whenever it changes.
  let onShow: (CalendarDate) -> Void
  let onSelect: (EKEvent) -> Void
  let onNewEvent: ((CalendarDate) -> Void)?
  let onLongPress: (TimelineLongPress.Phase, CalendarDate, DateInterval, CGFloat, CGFloat) -> Void

  @State private var dates: DateSpan
  /// The day in view. While that's today it moves on with the rollover, and
  /// otherwise it stays put.
  @State private var position: PagerPosition
  /// How many times the Today button has asked the pages to scroll back to
  /// where they opened. The pages act on each change.
  @State private var openingRequests = 0

  private static let reach = 3653

  /// Opens on `opening`, which is today unless the person was looking at
  /// another day before switching from a week.
  init(
    today: CalendarDate, opening: CalendarDate, pageFrame: DayFrame, coordinates: HorizonCoordinates,
    now: Date, draft: EventDraft?, canCreate: Bool,
    onShow: @escaping (CalendarDate) -> Void, onSelect: @escaping (EKEvent) -> Void,
    onNewEvent: ((CalendarDate) -> Void)?,
    onLongPress: @escaping (TimelineLongPress.Phase, CalendarDate, DateInterval, CGFloat, CGFloat) -> Void
  ) {
    self.today = today
    self.pageFrame = pageFrame
    self.coordinates = coordinates
    self.now = now
    self.draft = draft
    self.canCreate = canCreate
    self.onShow = onShow
    self.onSelect = onSelect
    self.onNewEvent = onNewEvent
    self.onLongPress = onLongPress
    // Only read when the pager is first made: SwiftUI keeps the state from
    // then on, and a later `today` moves `position` instead. Starting on a
    // page, rather than setting it once the pager appears, means the first
    // frame isn't the far end of the span. Set through the properties, which
    // have no default values, and after everything that isn't state: the
    // form TN3211 gives for Xcode 27's `@State` macro, and the property
    // wrapper's `init(wrappedValue:)` before it.
    dates = DateSpan(start: opening.adding(days: -Self.reach), count: 2 * Self.reach + 1, step: 1)
    position = PagerPosition(opening)
  }

  var body: some View {
    let calendar = Calendar.current
    let shown = position.date ?? today

    TimelinePages(
      today: today,
      pageFrame: pageFrame,
      coordinates: coordinates,
      now: now,
      pages: dates,
      position: $position,
      openingRequests: openingRequests
    ) { date, metrics in
      let day = Day.on(date, coordinates, calendar: calendar)
      let extent = pageFrame.interval(of: day, coordinates)
      DayPage(
        day: day,
        next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
        extent: extent,
        coordinates: coordinates,
        now: now,
        overhang: metrics.overhang,
        hourHeight: metrics.hourHeight,
        draft: draft?.date == date ? draft : nil,
        canCreate: canCreate,
        onSelect: onSelect,
        onLongPress: { phase, location in
          onLongPress(phase, date, extent, location.y, metrics.hourHeight)
        }
      )
    }
    .onChange(of: today) { old, new in
      if position.date == old { $position.move(to: new, from: old, within: dates) }
    }
    .onChange(of: position.date) { _, new in
      if let new { onShow(new) }
    }
    .calendarBar(
      title: title(shown, calendar: calendar),
      heading: heading(shown, calendar: calendar),
      isAwayFromToday: shown != today,
      onToday: {
        $position.move(to: today, from: shown, within: dates)
        openingRequests += 1
      },
      onNewEvent: onNewEvent.map { action in { action(shown) } }
    ) {
      DaylightSummary(day: Day.on(shown, coordinates, calendar: calendar))
    }
  }

  /// The day's name in full, e.g. `Sunday, October 11`, which VoiceOver
  /// reads for the screen and its heading.
  private func title(_ date: CalendarDate, calendar: Calendar) -> String {
    noon(of: date, calendar: calendar)?.formatted(.dateTime.weekday(.wide).month(.wide).day()) ?? ""
  }

  /// The day's date alone, e.g. `October 11`, which the bar shows: without
  /// its weekday, the longest fits the bar beside Today in a larger size.
  private func heading(_ date: CalendarDate, calendar: Calendar) -> String {
    noon(of: date, calendar: calendar)?.formatted(.dateTime.month(.wide).day()) ?? ""
  }
}

/// The bar over the pages, a day's or a week's: the one in view named at the
/// leading edge, large, with a summary beneath, and level with the name at
/// the trailing edge Today, where the pages are away from it, then a menu of
/// the spans and Settings.
///
/// Drawn by the screen rather than the navigation bar, which keeps a fixed
/// height whatever its items ask for: a large name with a line beneath ran
/// out of it over the timeline. Here the bar is as tall as its contents, the
/// name shrinks to fit beside the buttons rather than running under them,
/// and the buttons sit level with the name rather than the pair.
struct CalendarBar<Summary: View>: ViewModifier {
  /// What the screen is called, for VoiceOver, which reads it for the
  /// heading too.
  let title: String
  /// The name the bar shows, which can be shorter than `title`.
  let heading: String
  let isAwayFromToday: Bool
  let onToday: () -> Void
  let onNewEvent: (() -> Void)?
  /// The line beneath the heading.
  let summary: Summary

  @AppStorage(CalendarSpan.defaultsKey) private var span: CalendarSpan = .day
  @State private var showsSettings = false

  func body(content: Content) -> some View {
    content
      // Names the screen to Settings' back button.
      .navigationTitle(title)
      .toolbar(.hidden, for: .navigationBar)
      .safeAreaInset(edge: .top, spacing: 0) {
        VStack(alignment: .leading, spacing: 3) {
          HStack(spacing: 12) {
            Text(heading)
              .font(.largeTitle.weight(.bold))
              .lineLimit(1)
              .minimumScaleFactor(0.6)
              .frame(maxWidth: .infinity, alignment: .leading)
              .accessibilityLabel(title)
              .accessibilityAddTraits(.isHeader)
            controls
              .fixedSize()
          }
          summary
        }
        .padding(.horizontal)
        .padding(.top, 12)
        .padding(.bottom, 8)
        // A fixed height's worth of text, so at the largest sizes the bar
        // doesn't take over the screen.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        // Solid, so the timeline doesn't show through it as it scrolls up,
        // and up under the status bar.
        .background(.background)
      }
      .navigationDestination(isPresented: $showsSettings) {
        SettingsView()
      }
  }

  /// Today, then the menu, in one capsule as a navigation bar groups them.
  private var controls: some View {
    HStack(spacing: 0) {
      if isAwayFromToday {
        Button("Today", action: onToday)
          .padding(.leading, 16)
          .padding(.trailing, 4)
      }
      // Last, so it keeps the trailing corner whether or not Today shows
      // beside it. One menu for the spans and Settings rather than a button
      // each, so the name keeps the room.
      Menu {
        if let onNewEvent {
          Button(action: onNewEvent) {
            Label("New Event", systemImage: "plus")
          }
        }
        Picker("View", selection: $span) {
          Label("Day", systemImage: "rectangle.portrait").tag(CalendarSpan.day)
          Label("Week", systemImage: "rectangle.split.3x1").tag(CalendarSpan.week)
          Label("Year", systemImage: "calendar").tag(CalendarSpan.year)
        }
        .pickerStyle(.inline)
        Button {
          showsSettings = true
        } label: {
          Label("Settings", systemImage: "gearshape")
        }
      } label: {
        Label("More", systemImage: "ellipsis")
          .labelStyle(.iconOnly)
          .font(.title3.weight(.medium))
          .frame(width: 44, height: 44)
          .contentShape(.rect)
      }
    }
    .font(.body.weight(.medium))
    .foregroundStyle(.primary)
    .frame(minHeight: 44)
    .barCapsule()
  }
}

extension View {
  /// The bar over the pages (`CalendarBar`), headed by `heading`, or
  /// `title` where they're the same, with `summary` beneath.
  func calendarBar<Summary: View>(
    title: String, heading: String? = nil, isAwayFromToday: Bool, onToday: @escaping () -> Void,
    onNewEvent: (() -> Void)? = nil,
    @ViewBuilder summary: () -> Summary
  ) -> some View {
    modifier(
      CalendarBar(
        title: title, heading: heading ?? title, isAwayFromToday: isAwayFromToday, onToday: onToday,
        onNewEvent: onNewEvent, summary: summary()))
  }
}

/// `date` at noon in `calendar`, the instant to format it from: well clear of
/// any midnight a change of zone offset could skip.
func noon(of date: CalendarDate, calendar: Calendar) -> Date? {
  var noon = date.components()
  noon.hour = 12
  return calendar.date(from: noon)
}

/// The pager's scroll views: the pages side by side, paging sideways, in one
/// vertical scroll view that a pinch zooms. Each page is a day's or a
/// week's, laying out the same frame (`DayFrame`) at the same height, built
/// by `page` for its date: the day, or the week's first.
///
/// A page can carry a header of `headerHeight` above its timeline, which it
/// keeps pinned to the top of the screen as the timeline scrolls under it,
/// so where the timeline is on screen begins below that.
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
struct TimelinePages<Page: View>: View {
  let today: CalendarDate
  let pageFrame: DayFrame
  let coordinates: HorizonCoordinates
  let now: Date
  let pages: DateSpan
  /// The page in view, and which date each page shows.
  @Binding var position: PagerPosition
  /// Scrolls back to where the pages opened on each change.
  let openingRequests: Int
  /// How tall the header each page pins above its timeline is: none for a
  /// day's.
  let headerHeight: CGFloat
  /// The page for a date, laid out at the given metrics.
  let page: (CalendarDate, PageMetrics) -> Page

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

  /// A few points a minute: the most an hour spreads to. Computed, since a
  /// generic type can't store a static.
  private static var greatestHourHeight: CGFloat { 240 }

  init(
    today: CalendarDate, pageFrame: DayFrame, coordinates: HorizonCoordinates, now: Date, pages: DateSpan,
    position: Binding<PagerPosition>, openingRequests: Int, headerHeight: CGFloat = 0,
    @ViewBuilder page: @escaping (CalendarDate, PageMetrics) -> Page
  ) {
    self.today = today
    self.pageFrame = pageFrame
    self.coordinates = coordinates
    self.now = now
    self.pages = pages
    _position = position
    self.openingRequests = openingRequests
    self.headerHeight = headerHeight
    self.page = page
  }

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
    GeometryReader { viewport in
      let hourHeights = hourHeights(fitting: viewport.size.height)
      let hourHeight = clamped(pinch?.hourHeight ?? CGFloat(savedHourHeight), to: hourHeights)
      let pageHeight = headerHeight + DayTimeline.height(spanning: pageFrame.duration, hourHeight: hourHeight)
      let metrics = PageMetrics(
        hourHeight: hourHeight,
        // Deeper than anything beyond either end of the timelines can be:
        // the safe areas, and a pull past the end, which never reaches a
        // screen's height.
        overhang: viewport.size.height + viewport.safeAreaInsets.top + viewport.safeAreaInsets.bottom)
      ScrollView(.vertical) {
        ScrollView(.horizontal) {
          LazyHStack(spacing: 0) {
            ForEach(pages, id: \.self) { date in
              page(position.date(at: date), metrics)
                .containerRelativeFrame(.horizontal)
            }
          }
          .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $position.page)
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
        // About the top of the timeline on screen, just below any header.
        zoom(to: clamped(hourHeight * factor, to: hourHeights), from: hourHeight, about: headerHeight)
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
      // A new frame moves every time on the pages, so the place they were
      // scrolled to no longer shows what it did: open them afresh.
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
  ///
  /// A page's header sits above its timeline in the content and pinned over
  /// the top of the screen, so the two offset each other: the same position
  /// puts the same time just below it.
  private func opening(viewportHeight: CGFloat, hourHeight: CGFloat) -> CGFloat {
    let day = Day.on(today, coordinates, calendar: .current)
    let extent = pageFrame.interval(of: day, coordinates)
    let span = day.timeline(next: Day.on(today.adding(days: 1), coordinates, calendar: .current), coordinates)
    // Less the inset left for the first line's label.
    let start = DayTimeline.y(span.start, in: extent, hourHeight: hourHeight) - DayTimeline.edgeInset
    let visibleHeight = viewportHeight - headerHeight
    let top =
      span.start <= now && now < span.end
      ? max(start, DayTimeline.y(now, in: extent, hourHeight: hourHeight) - visibleHeight / 2) : start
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
            hours: hours(below: value.startLocation.y, hourHeight: hourHeight),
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
    let hours = hours(below: depth, hourHeight: from)
    savedHourHeight = Double(hourHeight)
    vertical.scrollTo(y: scrollMetrics.visibleTop + hours * (hourHeight - from))
  }

  /// The time `depth` points below the top of the screen, in hours from the
  /// top of the frame: past the header above the timeline, and the inset
  /// above its first line.
  private func hours(below depth: CGFloat, hourHeight: CGFloat) -> CGFloat {
    (scrollMetrics.visibleTop + depth - headerHeight - DayTimeline.edgeInset) / hourHeight
  }

  /// From an hour each label has room for, or the whole frame on screen at
  /// once in a viewport `height` tall where that's taller, as on an iPad, to
  /// a few points a minute.
  private func hourHeights(fitting height: CGFloat) -> ClosedRange<CGFloat> {
    let fitting = (height - headerHeight - 2 * DayTimeline.edgeInset) / CGFloat(pageFrame.duration / 3600)
    return min(max(fitting, DayTimeline.leastHourHeight), Self.greatestHourHeight)...Self.greatestHourHeight
  }

  private func clamped(_ value: CGFloat, to range: ClosedRange<CGFloat>) -> CGFloat {
    min(max(value, range.lowerBound), range.upperBound)
  }
}

/// What a page is laid out at, which a pinch changes every frame.
struct PageMetrics {
  /// How tall an hour is.
  let hourHeight: CGFloat
  /// How far the shading runs on above and below the timeline.
  let overhang: CGFloat
}

/// The pages a pager slides between (`PagerPosition.move`): which dates are
/// pages, and the page beside each.
protocol PagerPages {
  func contains(_ page: CalendarDate) -> Bool
  /// The page after `page`, or the one before where `later` is false.
  func page(beside page: CalendarDate, later: Bool) -> CalendarDate
}

/// Dates a fixed number of days apart, a day or a week, each worked out
/// when it's asked for, so a span of years costs nothing to make.
struct DateSpan: RandomAccessCollection, PagerPages {
  let start: CalendarDate
  let count: Int
  /// Days from each date to the next.
  let step: Int

  var startIndex: Int { 0 }
  var endIndex: Int { count }

  subscript(offset: Int) -> CalendarDate {
    start.adding(days: offset * step)
  }

  func contains(_ date: CalendarDate) -> Bool {
    let days = date.days(since: start)
    return days >= 0 && days < count * step && days % step == 0
  }

  func page(beside page: CalendarDate, later: Bool) -> CalendarDate {
    page.adding(days: later ? step : -step)
  }
}

/// Which page of a pager is in view, and the date each page shows: its own,
/// except for one standing in for another while a move slides it in.
///
/// A move goes a page at a time, as a swipe does, however far it's going, so
/// the date it goes to seems to sit beside whichever one is in view. Paging
/// the scroll view there outright would slide past, and build, every page
/// between, so the page beside the one in view, on the side the date lies,
/// shows that date instead of its own for as long as the slide takes. Once
/// it's in, the scroll view is set down on the date's own page, which looks
/// the same, so a swipe from there finds its real neighbours.
struct PagerPosition {
  /// A page showing another page's date.
  struct StandIn: Equatable {
    let page: CalendarDate
    let date: CalendarDate
  }

  /// The page the scroll view is on, nil while it's between pages.
  var page: CalendarDate?
  fileprivate(set) var standIn: StandIn?

  init(_ page: CalendarDate) {
    self.page = page
  }

  /// The date in view.
  var date: CalendarDate? { page.map(date(at:)) }

  /// The date `page` shows.
  func date(at page: CalendarDate) -> CalendarDate {
    if let standIn, standIn.page == page { return standIn.date }
    return page
  }
}

extension Binding where Value == PagerPosition {
  /// Slides from `current`, the date in view, to `target`, one of `pages`,
  /// as though it were the next page: in from the trailing side if it's
  /// later, the leading side if it's earlier.
  @MainActor
  func move(to target: CalendarDate, from current: CalendarDate, within pages: some PagerPages) {
    guard pages.contains(target), target != current else { return }
    // Already sliding, as when the day rolls over partway through, the
    // scroll view is between pages: set it down where it's going.
    guard wrappedValue.standIn == nil else {
      wrappedValue = PagerPosition(target)
      return
    }
    let beside = pages.page(beside: current, later: target > current)
    // At either end of the pages, there's no page beside to slide.
    guard pages.contains(beside) else {
      wrappedValue.page = target
      return
    }
    guard beside != target else {
      withAnimation { wrappedValue.page = target }
      return
    }
    let standIn = PagerPosition.StandIn(page: beside, date: target)
    // Offscreen until the slide brings it in, so it changes without
    // animating.
    wrappedValue.standIn = standIn
    withAnimation {
      wrappedValue.page = beside
    } completion: {
      // A later move has already set the pages down.
      guard wrappedValue.standIn == standIn else { return }
      // The same change sets the scroll view on the date's own page and
      // gives the stand-in back its own date, so neither shows: the one
      // looks just like the page left, and the other is now offscreen.
      // Where a swipe took over the slide and left it elsewhere, there's
      // only the stand-in to undo.
      var settled = wrappedValue
      if settled.page == beside { settled.page = target }
      settled.standIn = nil
      wrappedValue = settled
    }
  }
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
  let draft: EventDraft?
  let canCreate: Bool
  let onSelect: (EKEvent) -> Void
  let onLongPress: (TimelineLongPress.Phase, CGPoint) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var models = TimelineModelCache()

  var body: some View {
    let model = models.model(day: day, next: next, extent: extent, coordinates: coordinates, store: store)
    DayTimeline(
      model: model,
      now: now,
      overhang: overhang,
      hourHeight: hourHeight,
      draft: draft,
      canCreate: canCreate,
      onSelect: onSelect,
      onLongPress: onLongPress
    )
  }
}

/// The timeline model for the last day, place, calendars shown and store
/// revision it was asked for, so each layout at a new hour height takes the
/// one already built, and the first layout for a new key builds it there and
/// then rather than a frame later, which would show the page blank for that
/// frame as it slides in. A plain object, which SwiftUI doesn't watch, so
/// filling it isn't a change of state during layout. A day's page keeps
/// one, and so does each of a week's columns.
final class TimelineModelCache {
  private struct Key: Hashable {
    let day: Day
    let extent: DateInterval
    let coordinates: HorizonCoordinates
    let revision: Int
    let hidden: HiddenCalendars
    let readsEvents: Bool
  }

  private var key: Key?
  private var model: DayTimeline.Model?

  /// `day`'s model over `extent`, with the events the store has there, or
  /// none where `readsEvents` is false, which only a gutter wants.
  @MainActor
  func model(
    day: Day, next: Day, extent: DateInterval, coordinates: HorizonCoordinates, store: CalendarStore,
    readsEvents: Bool = true
  ) -> DayTimeline.Model {
    // Without events, nothing the store changes reaches the model.
    let key = Key(
      day: day, extent: extent, coordinates: coordinates, revision: readsEvents ? store.revision : 0,
      hidden: readsEvents ? store.hidden : HiddenCalendars(), readsEvents: readsEvents)
    if let model, self.key == key { return model }
    let built = DayTimeline.Model(
      day: day, next: next, extent: extent, coordinates: coordinates,
      // A zero-length event at the top still belongs here.
      events: readsEvents
        ? store.events(in: extent).filter {
          ($0.startDate < extent.end && $0.endDate > extent.start) || $0.startDate == extent.start
        } : [])
    self.key = key
    model = built
    return built
  }
}

/// How long the sun is up on `day`, from its sunrise to its sunset, after a
/// sun, e.g. `☀ 11h 32m`. The crossings themselves are on the timeline.
private struct DaylightSummary: View {
  let day: Day

  var body: some View {
    Group {
      switch day {
      case .sun(let cycle):
        let daylight = Duration.seconds(cycle.sunset.timeIntervalSince(cycle.sunrise))
        Text("\(daylightSymbol) \(daylight.formatted(.units(allowed: [.hours, .minutes], width: .narrow)))")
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

/// The sun that stands for "of daylight" before a length of it in the bar,
/// set in the line's own text so it sizes and colours with it.
var daylightSymbol: Text { Text(Image(systemName: "sun.max")) }

/// A clock time in the device's zone, e.g. `7:52`.
func clockTime(_ date: Date) -> String {
  date.formatted(date: .omitted, time: .shortened)
}

extension EKEvent {
  var objectIdentifier: ObjectIdentifier { ObjectIdentifier(self) }
}

extension View {
  /// Behind the bar's buttons: the glass iOS 26 puts behind a navigation
  /// bar's, or on earlier versions a faint fill.
  @ViewBuilder
  func barCapsule() -> some View {
    if #available(iOS 26, *) {
      glassEffect(.regular.interactive(), in: .capsule)
    } else {
      background(.fill.tertiary, in: .capsule)
    }
  }
}

/// An event whose details are open: one sheet for as long as it's the same
/// event.
private struct OpenEvent: Identifiable {
  let details: EventDetails
  var id: ObjectIdentifier { ObjectIdentifier(details.event) }
}
