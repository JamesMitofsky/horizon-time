import SwiftUI

#if os(macOS)
import AppKit
#endif

@main
struct HorizonCalendarApp: App {
  @State private var store = CalendarStore()
  @State private var location = LocationModel()
  @Environment(\.scenePhase) private var scenePhase

  var body: some Scene {
    WindowGroup {
      RootView()
        .environment(store)
        .environment(location)
        #if os(macOS)
          // A Mac's windows stay active while another app is in front, so
          // the scene phase below misses the return from System Settings.
          // The app becoming active doesn't.
          .onReceive(
            NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
          ) { _ in becameActive() }
          // The narrowest a day still reads at: the gutter, and a column of
          // events beside it.
          .frame(minWidth: 360, minHeight: 420)
        #endif
    }
    #if os(macOS)
      // A day runs down the screen, so the window opens tall, like a phone
      // held upright.
      .defaultSize(width: 520, height: 760)
    #endif
    .commands { DayCommands() }
    .onChange(of: scenePhase) { _, phase in
      // Back from Settings, or from somewhere else entirely.
      guard phase == .active else { return }
      becameActive()
    }
  }

  private func becameActive() {
    store.refreshAccess()
    location.refresh()
  }
}
