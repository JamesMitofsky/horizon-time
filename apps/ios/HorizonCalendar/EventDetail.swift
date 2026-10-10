import EventKit
import SwiftUI

#if os(iOS)
import EventKitUI

/// The system's own event view, read-only: attendees, location, notes and
/// the rest come for free, laid out the way Calendar lays them out.
struct EventDetail: UIViewControllerRepresentable {
  let event: EKEvent

  func makeUIViewController(context: Context) -> UINavigationController {
    let controller = EKEventViewController()
    controller.event = event
    controller.allowsEditing = false
    controller.allowsCalendarPreview = false
    return UINavigationController(rootViewController: controller)
  }

  func updateUIViewController(_ controller: UINavigationController, context: Context) {}
}
#else
/// The event, read-only. EventKitUI, whose event view iOS shows, isn't on
/// the Mac, so this lays out what that view shows: where and when, the
/// calendar, who's invited, the link and the notes.
struct EventDetail: View {
  let event: EKEvent
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      Form {
        Section {
          VStack(alignment: .leading, spacing: 4) {
            Text(event.title ?? "")
              .font(.title2.bold())
            if let location = event.location, !location.isEmpty {
              Text(location)
                .foregroundStyle(.secondary)
            }
          }
          .textSelection(.enabled)
          LabeledContent("When", value: when)
          LabeledContent("Calendar") {
            Label {
              Text(event.calendar.title)
            } icon: {
              Circle()
                .fill(event.calendar.displayColor)
                .frame(width: 10, height: 10)
            }
          }
        }
        if let attendees = event.attendees, !attendees.isEmpty {
          Section("Invitees") {
            ForEach(attendees, id: \.self) { attendee in
              LabeledContent(attendee.displayName, value: attendee.reply)
            }
          }
        }
        if let url = event.url {
          Section("URL") {
            Link(url.absoluteString, destination: url)
          }
        }
        if let notes = event.notes, !notes.isEmpty {
          Section("Notes") {
            Text(notes)
              .textSelection(.enabled)
          }
        }
      }
      .formStyle(.grouped)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") { dismiss() }
        }
      }
    }
    // A sheet on the Mac is as big as its content asks, and a form asks
    // for nothing.
    .frame(minWidth: 380, idealWidth: 420, minHeight: 320, idealHeight: 460)
  }

  /// E.g. `Saturday, October 10, 2026, 9:00 – 10:00 AM`.
  private var when: String {
    // A range can't run backwards, which a malformed event could.
    let end = max(event.endDate, event.startDate)
    return (event.startDate..<end).formatted(date: .complete, time: .shortened)
  }
}

extension EKParticipant {
  /// Their name, or failing that their address.
  fileprivate var displayName: String {
    if let name, !name.isEmpty { return name }
    let address = url.absoluteString
    return address.hasPrefix("mailto:") ? String(address.dropFirst("mailto:".count)) : address
  }

  /// Their answer to the invitation.
  fileprivate var reply: String {
    switch participantStatus {
    case .accepted: "Accepted"
    case .declined: "Declined"
    case .tentative: "Maybe"
    case .pending: "No reply"
    case .delegated: "Delegated"
    default: ""
    }
  }
}
#endif
