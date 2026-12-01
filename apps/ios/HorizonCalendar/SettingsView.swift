import SwiftUI

/// The app's settings, pushed from the bar's menu, each a page of its own,
/// with the site's credit at the foot of the screen.
struct SettingsView: View {
  @Environment(WatchPairing.self) private var watch

  var body: some View {
    List {
      NavigationLink {
        CalendarPicker()
      } label: {
        Label("Calendars", systemImage: "calendar")
      }
      NavigationLink {
        LockScreenWallpaperView()
      } label: {
        Label("Lock Screen Wallpaper", systemImage: "photo.on.rectangle")
      }
      NavigationLink {
        WidgetsView()
      } label: {
        Label("Widgets", systemImage: "square.grid.2x2")
      }
      // Only where there's a watch to add a face to, and a face to add.
      if watch.isPaired, !WatchFace.bundled.isEmpty {
        NavigationLink {
          WatchFacesView()
        } label: {
          Label("Apple Watch Faces", systemImage: "applewatch")
        }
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
