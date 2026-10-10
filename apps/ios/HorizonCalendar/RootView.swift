import SwiftUI

/// The calendar once both permissions are in hand, and what's needed until
/// then: calendar access to have anything to show, and location to know
/// where the sun rises.
struct RootView: View {
  @Environment(CalendarStore.self) private var store
  @Environment(LocationModel.self) private var location

  var body: some View {
    switch store.access {
    case .undetermined:
      Welcome()
    case .denied:
      PermissionNeeded(
        title: "Calendar Access Is Off",
        systemImage: "calendar.badge.exclamationmark",
        message: "Horizon Time & Calendar needs full access to read your calendars. It never changes them."
      )
    case .granted:
      if let coordinates = location.coordinates {
        DayScreen(coordinates: coordinates)
      } else if location.access == .denied {
        PermissionNeeded(
          title: "Location Is Off",
          systemImage: "location.slash",
          message:
            "Your days start at sunrise where you are, so Horizon Time & Calendar needs your approximate location."
        )
      } else {
        ProgressView("Finding your sunrise…")
          .onAppear {
            location.requestAccess()
            location.refresh()
          }
      }
    }
  }
}

private struct Welcome: View {
  @Environment(CalendarStore.self) private var store
  @Environment(LocationModel.self) private var location

  var body: some View {
    VStack(spacing: 24) {
      Spacer()
      Image(systemName: "sunrise")
        .font(.system(size: 64))
        .foregroundStyle(.orange)
      Text("Horizon Time & Calendar")
        .font(.largeTitle.bold())
        .multilineTextAlignment(.center)
      Text(
        "Your calendar, with each day running from one sunrise to the next, and its times read against the horizon."
      )
      .multilineTextAlignment(.center)
      .foregroundStyle(.secondary)
      Spacer()
      Text("It asks to read your calendars and for your approximate location.")
        .font(.footnote)
        .multilineTextAlignment(.center)
        .foregroundStyle(.secondary)
      Button {
        Task {
          await store.requestAccess()
          location.requestAccess()
        }
      } label: {
        Text("Continue").frame(maxWidth: .infinity)
      }
      .buttonStyle(.borderedProminent)
      .controlSize(.large)
    }
    .padding(32)
  }
}

private struct PermissionNeeded: View {
  let title: String
  let systemImage: String
  let message: String
  @Environment(\.openURL) private var openURL

  var body: some View {
    ContentUnavailableView {
      Label(title, systemImage: systemImage)
    } description: {
      Text(message)
    } actions: {
      Button("Open Settings") {
        if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
      }
      .buttonStyle(.borderedProminent)
    }
  }
}

// MARK: - Previews

#if DEBUG
  // The whole app over the sample week in Lyon (`SampleData`), live: page
  // between days, open the calendar picker, tap an event.
  #Preview("App") {
    SampleData.app()
  }

  #Preview("First launch") {
    SampleData.app(access: .undetermined)
  }
#endif
