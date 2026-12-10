import SwiftUI

@main
struct HorizonCalendarApp: App {
  @State private var store = CalendarStore()
  @State private var location = LocationModel()
  @State private var watch = WatchPairing()
  @Environment(\.scenePhase) private var scenePhase

  var body: some Scene {
    WindowGroup {
      RootView()
        .environment(store)
        .environment(location)
        .environment(watch)
    }
    .onChange(of: scenePhase) { _, phase in
      // Back from Settings, or from somewhere else entirely.
      guard phase == .active else { return }
      store.refreshAccess()
      store.scheduleTetherSync()
      location.refresh()
    }
  }
}
