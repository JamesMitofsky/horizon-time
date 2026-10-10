import EventKit
import HorizonTimeKit
import SwiftUI

/// One day at a time, sunrise to sunrise, stepped with the arrows or a
/// sideways swipe.
struct DayScreen: View {
  let coordinates: HorizonCoordinates

  @Environment(CalendarStore.self) private var store
  /// The day being looked at, or nil to follow the current one, which rolls
  /// over an hour before sunrise, or an hour before an earlier event, rather
  /// than at midnight.
  @State private var pinnedDate: CalendarDate?
  @State private var showingCalendars = false
  @State private var selection: EventSelection?

  var body: some View {
    NavigationStack {
      TimelineView(.everyMinute) { context in
        let calendar = Calendar.current
        let now = context.date
        let today = Day.date(onTimelineAt: now, coordinates, calendar: calendar) {
          store.timedEventStarts(in: $0)
        }
        let date = pinnedDate ?? today

        DayPage(
          day: Day.on(date, coordinates, calendar: calendar),
          next: Day.on(date.adding(days: 1), coordinates, calendar: calendar),
          coordinates: coordinates,
          now: now,
          onSelect: { selection = EventSelection(event: $0) }
        )
        .simultaneousGesture(
          DragGesture(minimumDistance: 24).onEnded { drag in
            let dx = drag.translation.width
            guard abs(dx) > 80, abs(dx) > 2 * abs(drag.translation.height) else { return }
            step(dx < 0 ? 1 : -1, today: today)
          }
        )
        .navigationTitle(title(date, calendar: calendar))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .topBarLeading) {
            Button("Calendars", systemImage: "calendar") { showingCalendars = true }
          }
          ToolbarItemGroup(placement: .topBarTrailing) {
            if date != today {
              Button("Today") { pinnedDate = nil }
            }
            Button("Previous Day", systemImage: "chevron.left") { step(-1, today: today) }
            Button("Next Day", systemImage: "chevron.right") { step(1, today: today) }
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

  private func step(_ days: Int, today: CalendarDate) {
    let next = (pinnedDate ?? today).adding(days: days)
    pinnedDate = next == today ? nil : next
  }

  private func title(_ date: CalendarDate, calendar: Calendar) -> String {
    var noon = date.components()
    noon.hour = 12
    guard let day = calendar.date(from: noon) else { return "" }
    return day.formatted(.dateTime.weekday(.wide).month(.wide).day())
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
  }
}

/// A clock time in the device's zone, e.g. `7:52`.
func clockTime(_ date: Date) -> String {
  date.formatted(date: .omitted, time: .shortened)
}

extension EKEvent {
  var objectIdentifier: ObjectIdentifier { ObjectIdentifier(self) }
}
