import SwiftUI

/// The app's settings, pushed from the bar's menu, each a page of its own,
/// with the site's credit at the foot of the screen.
struct SettingsView: View {
  var body: some View {
    List {
      NavigationLink {
        CalendarPicker()
      } label: {
        Label("Calendars", systemImage: "calendar")
      }
    }
    // Held to the foot of the screen rather than the end of the list.
    .safeAreaInset(edge: .bottom) {
      ParagondayCredit()
        .padding([.horizontal, .top])
        .padding(.bottom, 32)
        .background(Color(uiColor: .systemGroupedBackground))
    }
    .navigationTitle("Settings")
    .navigationBarTitleDisplayMode(.inline)
  }
}
