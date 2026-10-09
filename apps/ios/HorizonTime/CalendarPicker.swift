import EventKit
import SwiftUI

/// Which calendars the day shows, by account. Choices are kept across
/// launches (`HiddenCalendars`).
struct CalendarPicker: View {
  @Environment(CalendarStore.self) private var store
  @Environment(\.dismiss) private var dismiss

  private struct Account: Identifiable {
    let id: String
    let title: String
    var calendars: [EKCalendar]
  }

  /// The store's calendars arrive sorted by account, so grouping keeps that
  /// order.
  private var accounts: [Account] {
    var accounts: [Account] = []
    for calendar in store.calendars {
      let id = calendar.source?.sourceIdentifier ?? ""
      if accounts.last?.id == id {
        accounts[accounts.count - 1].calendars.append(calendar)
      } else {
        accounts.append(Account(id: id, title: calendar.source?.title ?? "", calendars: [calendar]))
      }
    }
    return accounts
  }

  var body: some View {
    NavigationStack {
      List {
        ForEach(accounts) { account in
          Section(account.title) {
            ForEach(account.calendars, id: \.calendarIdentifier) { calendar in
              let visible = store.isVisible(calendar)
              Button {
                store.setVisible(!visible, calendar)
              } label: {
                HStack {
                  Image(systemName: visible ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(calendar.color)
                    .imageScale(.large)
                  Text(calendar.title)
                    .foregroundStyle(.primary)
                }
              }
              .accessibilityAddTraits(visible ? .isSelected : [])
            }
          }
        }
      }
      .overlay {
        if store.calendars.isEmpty {
          ContentUnavailableView("No Calendars", systemImage: "calendar")
        }
      }
      .navigationTitle("Calendars")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") { dismiss() }
        }
      }
    }
  }
}
