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

  var body: some View {
    NavigationStack {
      TimelineView(.everyMinute) { context in
        let now = context.date
        // The current day, which rolls over an hour before sunrise, or an
        // hour before an earlier event, rather than at midnight.
        let today = Day.date(onTimelineAt: now, coordinates, calendar: .current) {
          store.timedEventStarts(in: $0)
        }
        DayPager(
          today: today,
          coordinates: coordinates,
          now: now,
          onSelect: { selection = EventSelection(event: $0) }
        )
        .toolbar {
          ToolbarItem(placement: .topBarLeading) {
            Button("Calendars", systemImage: "calendar") { showingCalendars = true }
          }
        }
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
/// The pages run ten years either side of the day the screen opened on
/// rather than without end. A lazy stack builds only the pages near the one
/// in view, so the span costs nothing until it's paged through, and a fixed
/// one never has to grow at its leading edge, which would shift the content
/// under a scroll view that's moving.
private struct DayPager: View {
  let today: CalendarDate
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  @State private var dates: DateSpan
  /// The day in view. While that's today it moves on with the rollover, and
  /// otherwise it stays put.
  @State private var position: CalendarDate?

  private static let reach = 3653

  init(
    today: CalendarDate, coordinates: HorizonCoordinates, now: Date, onSelect: @escaping (EKEvent) -> Void
  ) {
    self.today = today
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

    ScrollView(.horizontal) {
      LazyHStack(spacing: 0) {
        ForEach(dates, id: \.self) { date in
          DayPage(
            day: Day.on(date, coordinates, calendar: calendar),
            next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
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
    .onChange(of: today) { old, new in
      if position == old { move(to: new) }
    }
    .navigationTitle(title(shown, calendar: calendar))
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItemGroup(placement: .topBarTrailing) {
        if shown != today {
          Button("Today") { move(to: today) }
        }
        Button("Previous Day", systemImage: "chevron.left") { move(to: shown.adding(days: -1)) }
        Button("Next Day", systemImage: "chevron.right") { move(to: shown.adding(days: 1)) }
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
/// The timeline scrolls further up than its span, through its `window`.
private struct DayPage: View {
  let day: Day
  /// The page after this one, whose top is where this one's timeline ends.
  let next: Day
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var contents: Contents?

  private struct FetchKey: Hashable {
    let day: Day
    let next: Day
    let revision: Int
    let hidden: HiddenCalendars
  }

  private struct Contents {
    let key: FetchKey
    let span: DateInterval
    let window: DateInterval
    /// All-day events on the day, and timed ones in its window.
    let allDay: [EKEvent]
    let timed: [EKEvent]
  }

  var body: some View {
    let key = FetchKey(day: day, next: next, revision: store.revision, hidden: store.hidden)
    // Until the fetch for this key has run, the span without events, rather
    // than another day's.
    let current = contents.flatMap { $0.key == key ? $0 : nil }
    VStack(spacing: 0) {
      header
      if let allDay = current?.allDay, !allDay.isEmpty {
        AllDayStrip(events: allDay, onSelect: onSelect)
      }
      Divider()
      DayTimeline(
        day: day,
        span: current?.span ?? day.timeline(next: next, coordinates) { _ in [] },
        window: current?.window ?? day.window(next: next, coordinates) { _ in [] },
        events: current?.timed ?? [],
        coordinates: coordinates,
        now: now,
        onSelect: onSelect
      )
    }
    .onChange(of: key, initial: true) { _, key in
      contents = fetch(key)
    }
  }

  private func fetch(_ key: FetchKey) -> Contents {
    let span = day.timeline(next: next, coordinates) { store.timedEventStarts(in: $0) }
    let window = day.window(next: next, coordinates) { store.timedEventStarts(in: $0) }
    // All-day events still go by the day itself: which dates' they are
    // doesn't change with the timeline's lead.
    let hull = DateInterval(
      start: min(window.start, day.interval.start), end: max(window.end, day.interval.end))
    let events = store.events(in: hull)
    func overlaps(_ event: EKEvent, _ interval: DateInterval) -> Bool {
      event.startDate < interval.end && event.endDate > interval.start
    }
    return Contents(
      key: key,
      span: span,
      window: window,
      allDay: events.filter { $0.isAllDay && overlaps($0, day.interval) },
      // A zero-length event at the top still belongs here.
      timed: events.filter {
        !$0.isAllDay && (overlaps($0, window) || $0.startDate == window.start)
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
