import HorizonTimeKit
import SwiftUI

/// The app's settings, pushed from the day screen's cog, each a page of its
/// own or a control in place, with the site's credit at their foot.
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
            ? "Swiping between days keeps each clock time at the same height, and sunrise and sunset move."
            : "Swiping between days keeps sunrise at the same height, and the clock times and sunset move.")
      }
      Section {
      } footer: {
        ParagondayCredit()
      }
    }
    .navigationTitle("Settings")
    .navigationBarTitleDisplayMode(.inline)
  }
}
