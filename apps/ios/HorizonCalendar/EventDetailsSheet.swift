import EventKit
import HorizonTimeKit
import SwiftUI

/// An event's details, with its times in Horizon Time as the event sheet
/// shows them. The app's own rather than the system's event view, which
/// shows only the clock and fills itself in a moment after it appears.
///
/// Everything shown is read up front into `EventDetails`, so the sheet
/// opens filled in, and read again whenever the calendar changes, so an
/// edit, or the keeper moving the event, shows at once.
struct EventDetailsSheet: View {
  @Environment(CalendarStore.self) private var store
  @Environment(\.dismiss) private var dismiss
  @State private var details: EventDetails
  @State private var isEditing = false
  /// Where the person is, for an event that isn't tethered.
  private let here: HorizonCoordinates

  init(details: EventDetails, here: HorizonCoordinates) {
    _details = State(initialValue: details)
    self.here = here
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          VStack(alignment: .leading, spacing: 4) {
            Text(details.title)
              .font(.title2.bold())
            if let location = details.location {
              Text(location)
                .foregroundStyle(.secondary)
            }
            Text(details.dateLine)
              .font(.subheadline)
              .foregroundStyle(.secondary)
          }
          .padding(.vertical, 4)
        }
        Section {
          timeRow("Starts", details.start, details.startMoment)
          timeRow("Ends", details.end, details.endMoment)
        }
        if details.repeats != .never || details.staysAt != nil {
          Section {
            if details.repeats != .never {
              LabeledContent("Repeat", value: details.repeatText)
            }
            if let staysAt = details.staysAt {
              LabeledContent("Stays at", value: staysAt)
            }
          }
        }
        Section {
          LabeledContent("Calendar") {
            HStack(spacing: 6) {
              Circle()
                .fill(details.calendarColor)
                .frame(width: 10, height: 10)
                .accessibilityHidden(true)
              Text(details.calendarTitle)
            }
          }
          LabeledContent("Alert", value: details.alert.name)
        }
        if !details.attendees.isEmpty {
          Section("Invitees") {
            ForEach(details.attendees) { attendee in
              LabeledContent(attendee.name, value: attendee.status)
            }
          }
        }
        if details.url != nil || details.notes != nil {
          Section {
            if let url = details.url {
              Link(url.absoluteString, destination: url)
                .lineLimit(1)
            }
            if let notes = details.notes {
              Text(notes)
                .textSelection(.enabled)
            }
          }
        }
        if details.allowsEditing {
          Section {
            DeleteEventButton(event: details.event, isOccurrence: details.isOccurrence) {
              dismiss()
            }
          }
        }
      }
      .navigationTitle("Event Details")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Close", systemImage: "xmark") { dismiss() }
            .labelStyle(.iconOnly)
        }
        if details.allowsEditing {
          ToolbarItem(placement: .primaryAction) {
            Button("Edit") { isEditing = true }
          }
        }
      }
    }
    .sheet(isPresented: $isEditing) {
      NewEventSheet(
        editing: details.event, series: store.series(of: details.event),
        tether: store.tether(of: details.event), coordinates: here,
        onFinish: { outcome in
          isEditing = false
          // Nothing left to show once it's deleted.
          if outcome == .deleted { dismiss() }
        })
    }
    .onChange(of: store.revision) { reload() }
  }

  private func timeRow(_ title: String, _ instant: Date, _ moment: HorizonMoment?) -> some View {
    LabeledContent(title) {
      if let moment {
        HorizonReadingLabel(instant: instant, moment: moment)
      } else {
        // No sun to count from: the clock alone.
        Text(clockTime(instant))
          .monospacedDigit()
      }
    }
    .accessibilityElement(children: .combine)
  }

  /// Reads the event again after the calendar changed, and closes where it
  /// has gone.
  private func reload() {
    guard details.event.refresh() else {
      dismiss()
      return
    }
    details = EventDetails(details.event, store: store, here: here)
  }
}

/// What an event's details show, read from it once.
struct EventDetails {
  struct Attendee: Identifiable {
    let id: Int
    let name: String
    let status: String
  }

  let event: EKEvent
  let title: String
  let location: String?
  let notes: String?
  let url: URL?
  let start: Date
  let end: Date
  /// The readings, where the sun crosses the horizon around them.
  let startMoment: HorizonMoment?
  let endMoment: HorizonMoment?
  /// The day it's on, e.g. `Saturday, December 5, 2026`.
  let dateLine: String
  let repeats: EventRepeat
  let repeatsThrough: Date?
  /// What it stays at, worded for this start, e.g. `30 min before solar
  /// noon`, or `Clock time`; nil where the sun doesn't cross the horizon.
  let staysAt: String?
  let calendarTitle: String
  let calendarColor: Color
  let alert: EventAlert
  let attendees: [Attendee]
  let isOccurrence: Bool
  let allowsEditing: Bool

  /// The sun is read where the event was tethered, as the editor reads it,
  /// and otherwise at `here`.
  @MainActor
  init(_ event: EKEvent, store: CalendarStore, here: HorizonCoordinates) {
    let calendar = Calendar.current
    let tethered = store.tether(of: event)
    let coordinates = tethered?.coordinates ?? here
    let series = store.series(of: event)
    self.event = event
    title = event.title?.isEmpty == false ? event.title! : "New Event"
    location = event.location?.isEmpty == false ? event.location : nil
    notes = event.notes?.isEmpty == false ? event.notes : nil
    url = event.url
    start = event.startDate
    end = event.endDate
    startMoment = HorizonMoment.of(start, coordinates, calendar: calendar)
    endMoment = HorizonMoment.of(end, coordinates, calendar: calendar)
    let page = startMoment.flatMap { noon(of: $0.date, calendar: calendar) } ?? start
    dateLine = page.formatted(.dateTime.weekday(.wide).month(.wide).day().year())
    (repeats, repeatsThrough) = EventRepeat.of(series, starting: start, calendar: calendar)
    if SunCycle.containing(start, coordinates) == nil {
      staysAt = nil
    } else if let tether = tethered?.anchor.tether,
      let anchor = SunAnchor.capture(start, tether: tether, coordinates)?.anchor
    {
      staysAt = anchor.summary
    } else {
      staysAt = "Clock time"
    }
    calendarTitle = event.calendar?.title ?? ""
    calendarColor = event.calendar?.color ?? .accentColor
    alert = EventAlert(event.alarms ?? [])
    attendees = (event.attendees ?? []).enumerated().map { index, person in
      Attendee(
        id: index, name: person.name ?? person.url.absoluteString,
        status: person.participantStatus.name)
    }
    isOccurrence = series != nil
    allowsEditing = event.calendar?.allowsContentModifications ?? false
  }

  /// E.g. `Every Week` or `Every Week, until Mar 4, 2027`.
  var repeatText: String {
    guard let repeatsThrough else { return repeats.name }
    return "\(repeats.name), until \(repeatsThrough.formatted(date: .abbreviated, time: .omitted))"
  }
}

extension EKParticipantStatus {
  var name: String {
    switch self {
    case .accepted: "Accepted"
    case .declined: "Declined"
    case .tentative: "Maybe"
    case .delegated: "Delegated"
    case .completed: "Completed"
    case .inProcess: "In Process"
    case .pending: "Invited"
    case .unknown: ""
    @unknown default: ""
    }
  }
}
