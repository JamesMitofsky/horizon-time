import HorizonTimeKit
import SwiftUI

/// The app's settings, pushed from the day screen's cog, each a page of its
/// own or a control in place, with the site's credit at the foot of the
/// screen.
struct SettingsView: View {
  @AppStorage(DayAlignment.defaultsKey) private var alignment: DayAlignment = .utc

  var body: some View {
    List {
      NavigationLink {
        CalendarPicker()
      } label: {
        Label("Calendars", systemImage: "calendar")
      }
      Section {
        LabeledContent("Align days by") {
          Picker("Align days by", selection: $alignment) {
            Text("UTC").tag(DayAlignment.utc)
            Text("Horizon Time").tag(DayAlignment.horizonTime)
          }
          .pickerStyle(.segmented)
          .labelsHidden()
          .fixedSize()
        }
      } footer: {
        Text(
          alignment == .utc
            ? "When swiping, UTC is vertically fixed"
            : "When swiping, Horizon Time is vertically fixed")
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
