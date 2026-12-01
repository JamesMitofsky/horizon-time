import SwiftUI

/// The app's settings, pushed from the bar's menu, each a page of its own,
/// with the site's credit at the foot of the screen.
struct SettingsView: View {
  @Environment(WatchPairing.self) private var watch

  var body: some View {
    List {
      settingsRow("Calendars", systemImage: "calendar") {
        CalendarPicker()
      }
      settingsRow("Lock Screen Wallpaper", systemImage: "photo.on.rectangle") {
        LockScreenWallpaperView()
      }
      settingsRow("Widgets", systemImage: "square.grid.2x2") {
        WidgetsView()
      }
      // Only where there's a watch to add a face to, and a face to add.
      if watch.isPaired, !WatchFace.bundled.isEmpty {
        settingsRow("Apple Watch Faces", systemImage: "applewatch") {
          WatchFacesView()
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

  private func settingsRow<Destination: View>(
    _ title: String,
    systemImage: String,
    @ViewBuilder destination: () -> Destination
  ) -> some View {
    NavigationLink {
      destination()
    } label: {
      Label {
        Text(title)
      } icon: {
        Image(systemName: systemImage)
          .foregroundStyle(.primary)
      }
    }
  }
}
