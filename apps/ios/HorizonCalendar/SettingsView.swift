import SwiftUI

/// The app's settings, pushed from the bar's menu, each a page of its own,
/// with the site's credit at the foot of the screen.
struct SettingsView: View {
  private static let privacyPolicyURL = URL(
    string: "https://horizontime.ordinaryshapes.com/privacy-policy"
  )!

  @Environment(WatchPairing.self) private var watch

  var body: some View {
    List {
      Section {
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

      Section {
        linkRow(
          "Privacy Policy",
          systemImage: "hand.raised",
          destination: Self.privacyPolicyURL
        )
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

  private func linkRow(
    _ title: String,
    systemImage: String,
    destination: URL
  ) -> some View {
    Link(destination: destination) {
      HStack {
        Label {
          Text(title)
            .foregroundStyle(.primary)
        } icon: {
          Image(systemName: systemImage)
            .foregroundStyle(.primary)
        }
        Spacer()
        Image(systemName: "arrow.up.right")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(.tertiary)
          .accessibilityHidden(true)
      }
      .contentShape(Rectangle())
    }
  }
}
