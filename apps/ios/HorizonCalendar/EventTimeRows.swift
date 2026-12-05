import HorizonTimeKit
import SwiftUI

/// A form's rows for one end of an event: its date, and its time as Horizon
/// Time with the clock beneath, which opens wheels to change it. Where the sun
/// doesn't cross the horizon there's no reading, and the clock is entered.
struct EventTimeRows: View {
  let title: String
  @Binding var instant: Date
  let coordinates: HorizonCoordinates
  /// Whether the wheels are open.
  let isOpen: Bool
  let onToggle: () -> Void
  /// Marked where the event would end before it starts.
  var isInvalid = false

  private var calendar: Calendar { .current }

  private var moment: HorizonMoment? {
    HorizonMoment.of(instant, coordinates, calendar: calendar)
  }

  var body: some View {
    if let moment {
      HStack(spacing: 8) {
        Text(title)
        Spacer(minLength: 0)
        DatePicker("\(title) date", selection: date(of: moment), displayedComponents: .date)
          .labelsHidden()
          .fixedSize()
        Button(action: onToggle) {
          HorizonReadingLabel(
            instant: instant, moment: moment, isStruck: isInvalid,
            // Said outright: a bordered button's own colour would dim it.
            color: isInvalid ? .red : isOpen ? .accentColor : .primary)
        }
        .buttonStyle(.bordered)
        .tint(isOpen ? .accentColor : .gray)
        .accessibilityLabel("\(title) time, \(HorizonReadingLabel.spoken(instant, moment))")
      }
      if isOpen {
        HorizonReadingWheel(moment: reading(of: moment), coordinates: coordinates)
          .frame(height: 180)
      }
    } else {
      DatePicker(title, selection: $instant)
    }
  }

  private func reading(of moment: HorizonMoment) -> Binding<HorizonMoment> {
    Binding(
      get: { moment },
      set: { if let new = $0.instant(coordinates) { instant = new } })
  }

  /// The page's date. Choosing another keeps the same reading there, so a
  /// time two hours past sunrise stays two hours past it.
  private func date(of moment: HorizonMoment) -> Binding<Date> {
    Binding(
      get: { noon(of: moment.date, calendar: calendar) ?? instant },
      set: { chosen in
        let parts = calendar.dateComponents([.year, .month, .day], from: chosen)
        var moved = moment
        moved.date = CalendarDate(year: parts.year!, month: parts.month!, day: parts.day!)
        if let new = moved.instant(coordinates) {
          instant = new
        } else {
          // No sun there to count from, so the clock goes.
          let days = moved.date.days(since: moment.date)
          instant = calendar.date(byAdding: .day, value: days, to: instant) ?? instant
        }
      })
  }
}

/// An instant as its Horizon Time reading, with the clock beneath: how the
/// event sheet and the event's details both show a time.
struct HorizonReadingLabel: View {
  let instant: Date
  /// The reading, on the page it's read on.
  let moment: HorizonMoment
  var isStruck = false
  var color: Color = .primary

  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      Text(moment.text)
        .strikethrough(isStruck)
        .foregroundStyle(color)
      Text(Self.clock(instant, on: moment.date))
        .font(.caption)
        .foregroundStyle(Color.secondary)
    }
    .monospacedDigit()
    .lineLimit(1)
    .minimumScaleFactor(0.8)
  }

  /// For VoiceOver: the reading, then the clock.
  static func spoken(_ instant: Date, _ moment: HorizonMoment) -> String {
    "\(moment.text), \(clock(instant, on: moment.date))"
  }

  /// The clock time, with its date where that isn't the page's: late in a
  /// night, the clock can be a day on from the page it's shown on.
  static func clock(_ instant: Date, on page: CalendarDate) -> String {
    let parts = Calendar.current.dateComponents([.year, .month, .day], from: instant)
    let onPage = parts.year == page.year && parts.month == page.month && parts.day == page.day
    return onPage
      ? clockTime(instant)
      : "\(clockTime(instant)), \(instant.formatted(.dateTime.month(.abbreviated).day()))"
  }
}
