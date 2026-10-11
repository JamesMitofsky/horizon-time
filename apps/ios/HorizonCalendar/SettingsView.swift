import SwiftUI

/// The app's settings, pushed from the day screen's cog, each a page of its
/// own.
struct SettingsView: View {
  var body: some View {
    List {
      NavigationLink {
        CalendarPicker()
      } label: {
        Label("Calendars", systemImage: "tray")
      }
    }
    .navigationTitle("Settings")
    .navigationBarTitleDisplayMode(.inline)
  }
}
