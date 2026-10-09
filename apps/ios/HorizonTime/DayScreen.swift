import EventKit
import HorizonTimeKit
import SwiftUI

/// One day at a time, sunrise to sunrise, stepped with the arrows or a
/// sideways swipe.
struct DayScreen: View {
  let coordinates: HorizonCoordinates

  /// The day being looked at, or nil to follow the current one, which rolls
  /// over at sunrise rather than at midnight.
  @State private var pinnedDate: CalendarDate?
  @State private var showingCalendars = false
  @State private var selection: EventSelection?

  var body: some View {
    NavigationStack {
      TimelineView(.everyMinute) { context in
        let calendar = Calendar.current
        let now = context.date
        let today = Day.date(containing: now, coordinates, calendar: calendar)
        let date = pinnedDate ?? today

        DayPage(
          day: Day.on(date, coordinates, calendar: calendar),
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

/// A day's header, all-day events and timeline, with its events fetched
/// again whenever the day, the calendars shown, or the store change.
private struct DayPage: View {
  let day: Day
  let coordinates: HorizonCoordinates
  let now: Date
  let onSelect: (EKEvent) -> Void

  @Environment(CalendarStore.self) private var store
  @State private var events: [EKEvent] = []

  private struct FetchKey: Hashable {
    let interval: DateInterval
    let revision: Int
    let hidden: HiddenCalendars
  }

  var body: some View {
    let allDay = events.filter(\.isAllDay)
    VStack(spacing: 0) {
      header
      if !allDay.isEmpty {
        AllDayStrip(events: allDay, onSelect: onSelect)
      }
      Divider()
      DayTimeline(
        day: day,
        events: events.filter { !$0.isAllDay },
        coordinates: coordinates,
        now: now,
        onSelect: onSelect
      )
    }
    .onChange(
      of: FetchKey(interval: day.interval, revision: store.revision, hidden: store.hidden),
      initial: true
    ) {
      events = store.events(in: day.interval)
    }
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
