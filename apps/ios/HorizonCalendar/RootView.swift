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
        message: "Horizon Time & Calendar needs full access to read your calendars. It never changes them.",
        settings: .calendars
      )
    case .granted:
      if let coordinates = location.coordinates {
        DayScreen(coordinates: coordinates)
      } else if location.access == .denied {
        PermissionNeeded(
          title: "Location Is Off",
          systemImage: "location.slash",
          message:
            "Your days start at sunrise where you are, so Horizon Time & Calendar needs your approximate location.",
          settings: .location
        )
      } else if location.fixFailed {
        LocationNotFound()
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
  let settings: SettingsPane
  @Environment(\.openURL) private var openURL

  var body: some View {
    ContentUnavailableView {
      Label(title, systemImage: systemImage)
    } description: {
      Text(message)
    } actions: {
      Button(SettingsPane.buttonTitle) {
        if let url = settings.url { openURL(url) }
      }
      .buttonStyle(.borderedProminent)
    }
  }
}

/// Where the person turns a permission back on. On iPhone and iPad that's
/// the app's own page in Settings, which has both switches; on the Mac it's
/// the matching list under Privacy & Security in System Settings.
private enum SettingsPane {
  case calendars
  case location

  var url: URL? {
    #if os(macOS)
      switch self {
      case .calendars:
        return URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars")
      case .location:
        return URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices")
      }
    #else
      return URL(string: UIApplication.openSettingsURLString)
    #endif
  }

  static var buttonTitle: String {
    #if os(macOS)
      return "Open System Settings"
    #else
      return "Open Settings"
    #endif
  }
}

/// Location is allowed but no fix came, and there's no earlier place to use.
private struct LocationNotFound: View {
  @Environment(LocationModel.self) private var location

  var body: some View {
    ContentUnavailableView {
      Label("Can’t Find Your Location", systemImage: "location.magnifyingglass")
    } description: {
      Text(message)
    } actions: {
      Button("Try Again") { location.refresh() }
        .buttonStyle(.borderedProminent)
    }
  }

  private var message: String {
    let reason = "Your days start at sunrise where you are, and your location couldn’t be found."
    #if os(macOS)
      // A Mac finds itself from the Wi-Fi networks around it.
      return reason + " Turning on Wi-Fi lets your Mac find it."
    #else
      return reason
    #endif
  }
}
