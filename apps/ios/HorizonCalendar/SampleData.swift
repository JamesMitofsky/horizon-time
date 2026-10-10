#if DEBUG
  import EventKit
  import HorizonTimeKit
  import SwiftUI

  /// A place, a week of plans, and the app's models set up from them, for
  /// Xcode Previews: Lyon, with events made in memory, so the canvas needs
  /// neither calendar nor location access.
  @MainActor enum SampleData {
    static let coordinates = HorizonCoordinates(latitude: 45.764, longitude: 4.8357)
    static let zone = TimeZone(identifier: "Europe/Paris")!

    static var calendar: Calendar {
      var calendar = Calendar(identifier: .gregorian)
      calendar.timeZone = zone
      return calendar
    }

    /// Reads clock times, and `Calendar.current`, in Lyon's zone. The canvas
    /// runs each preview in a process of its own, set to the Mac's zone, so
    /// this changes nothing outside it.
    static func useLyonTime() {
      NSTimeZone.default = zone
    }

    /// `hour:minute` on `date` in Lyon.
    static func instant(_ date: CalendarDate, _ hour: Int, _ minute: Int) -> Date {
      var parts = date.components()
      parts.hour = hour
      parts.minute = minute
      return calendar.date(from: parts)!
    }

    /// A store over the sample week, starting with no calendar hidden.
    static func store(access: CalendarStore.Access = .granted) -> CalendarStore {
      let suite = "SampleData"
      let defaults = UserDefaults(suiteName: suite)!
      defaults.removePersistentDomain(forName: suite)
      return CalendarStore(source: SampleEventSource(access: access), defaults: defaults)
    }

    /// The whole app as it launches, at the current time. With `access`
    /// undetermined it opens on the welcome screen, whose button grants it.
    static func app(access: CalendarStore.Access = .granted) -> some View {
      useLyonTime()
      return RootView()
        .environment(store(access: access))
        .environment(LocationModel(fixed: coordinates))
    }
  }

  /// A week of plans that repeats, made as each day is asked for, so the
  /// pager never runs out of them. A day keeps the same events between
  /// fetches, as it would in EventKit.
  @MainActor final class SampleEventSource: EventSource {
    private(set) var access: CalendarStore.Access
    private let eventStore = EKEventStore()
    private let personal: EKCalendar
    private let work: EKCalendar
    private var plans: [CalendarDate: [EKEvent]] = [:]

    init(access: CalendarStore.Access) {
      self.access = access
      personal = Self.calendar("Personal", .systemBlue, eventStore)
      work = Self.calendar("Work", .systemGreen, eventStore)
    }

    /// Granted straight away, so a preview of the first launch gets past
    /// its welcome.
    func requestAccess() async {
      access = .granted
    }

    func calendars() -> [EKCalendar] {
      [personal, work]
    }

    func events(in interval: DateInterval, calendars: [EKCalendar]) -> [EKEvent] {
      let calendar = SampleData.calendar
      // From the day before, whose evening can run into the interval.
      let first = calendar.dateComponents([.year, .month, .day], from: interval.start)
      var date = CalendarDate(year: first.year!, month: first.month!, day: first.day!).adding(days: -1)
      var events: [EKEvent] = []
      while SampleData.instant(date, 0, 0) < interval.end {
        events += plans(on: date)
        date = date.adding(days: 1)
      }
      return events.filter { event in
        calendars.contains { $0 === event.calendar }
          && event.startDate < interval.end && event.endDate > interval.start
      }
    }

    /// Nothing changes the sample week.
    func onChange(_ handler: @escaping @MainActor @Sendable () -> Void) {}

    private func plans(on date: CalendarDate) -> [EKEvent] {
      if let made = plans[date] { return made }
      func event(_ title: String, _ hour: Int, _ minute: Int, minutes: Int, _ calendar: EKCalendar) -> EKEvent {
        let event = EKEvent(eventStore: eventStore)
        event.title = title
        event.startDate = SampleData.instant(date, hour, minute)
        event.endDate = event.startDate.addingTimeInterval(TimeInterval(minutes * 60))
        event.calendar = calendar
        return event
      }
      func allDay(_ title: String, _ calendar: EKCalendar) -> EKEvent {
        let event = EKEvent(eventStore: eventStore)
        event.title = title
        event.isAllDay = true
        event.startDate = SampleData.instant(date, 0, 0)
        // EventKit ends an all-day event a second before the next midnight.
        event.endDate = SampleData.instant(date.adding(days: 1), 0, 0).addingTimeInterval(-1)
        event.calendar = calendar
        return event
      }

      // Sunday is 1.
      let weekday = SampleData.calendar.component(.weekday, from: SampleData.instant(date, 12, 0))
      var made: [EKEvent] = []
      switch weekday {
      case 1:
        made = [
          allDay("Day trip to Annecy", personal),
          event("Train to Annecy", 8, 30, minutes: 110, personal),
          event("Train back", 18, 0, minutes: 110, personal),
        ]
      case 7:
        made = [
          // Before sunrise for most of the year, so it pulls the day's top
          // up to an hour above it.
          event("Run along the Saône", 6, 45, minutes: 45, personal),
          event("Croix-Rousse market", 9, 30, minutes: 90, personal),
          event("Lunch", 12, 30, minutes: 60, personal),
          // Overlaps lunch, for side-by-side columns.
          event("Call home", 13, 0, minutes: 30, personal),
          event("Fourvière at sunset", 18, 45, minutes: 60, personal),
          event("Dinner", 20, 15, minutes: 120, personal),
        ]
      default:
        if [2, 4, 6].contains(weekday) { made.append(event("Run along the Saône", 6, 45, minutes: 45, personal)) }
        made += [
          event("Standup", 9, 30, minutes: 15, work),
          event("Focus time", 10, 0, minutes: 120, work),
          event("Lunch", 12, 30, minutes: 60, personal),
        ]
        if [3, 5].contains(weekday) { made.append(event("Design review", 13, 0, minutes: 45, work)) }
        if weekday == 4 { made.append(event("Climbing", 18, 30, minutes: 90, personal)) }
        if weekday == 6 { made.append(event("Drinks on the quays", 19, 0, minutes: 120, personal)) }
      }
      plans[date] = made
      return made
    }

    private static func calendar(_ title: String, _ color: UIColor, _ eventStore: EKEventStore) -> EKCalendar {
      let calendar = EKCalendar(for: .event, eventStore: eventStore)
      calendar.title = title
      calendar.cgColor = color.cgColor
      return calendar
    }
  }
#endif
