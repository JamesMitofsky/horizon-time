import EventKit
import SwiftUI

/// Which calendars the day shows, by account. Choices are kept across
/// launches (`HiddenCalendars`). The app's only settings, so the site's
/// credit sits at their foot.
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
        Section {
        } footer: {
          ParagondayCredit()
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

/// The credit at the foot of every page of the site
/// (`apps/web/src/components/ParagondayCredit.svelte`), in the same words,
/// with the name drawn the way the site draws it: italic, serif, in the
/// primary colour, underlined faintly and followed by an arrow. The site's
/// face is a commercial one licensed for the web, so the name is set in the
/// system serif instead.
private struct ParagondayCredit: View {
  private static let url = URL(string: "https://paragonday.systems/")!

  var body: some View {
    // A no-break space and a word joiner keep the name and its arrow on one
    // line, as the site's whitespace-nowrap does.
    let name = Text("Paragonday\u{00A0}Systems")
      .font(.system(.footnote, design: .serif).italic())
      .foregroundStyle(.primary)
      .underline(color: Color(uiColor: .tertiaryLabel))
    let arrow = Text(Image(systemName: "arrow.up.right"))
      .font(.caption2)
      .foregroundStyle(.tertiary)
    // The whole line is the link, a larger target than the name alone.
    Link(destination: Self.url) {
      Text("An artifact in dialogue with \(name)\u{2060}\(arrow)")
        .foregroundStyle(.secondary)
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .accessibilityLabel("An artifact in dialogue with Paragonday Systems")
  }
}
