import AppIntents
import SwiftUI

@main
struct HorizonCalendarApp: App {
  @State private var store: CalendarStore
  @State private var location = LocationModel()
  @State private var watch = WatchPairing()
  @Environment(\.scenePhase) private var scenePhase

  init() {
    let store = CalendarStore()
    _store = State(initialValue: store)
    // Siri runs its actions in this process, with the window or without it,
    // and they save through this store: a second one would keep sun tethers
    // of its own and write over these.
    AppDependencyManager.shared.add(dependency: store)
    SiriShortcuts.updateAppShortcutParameters()
  }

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
      store.syncTethers()
      location.refresh()
    }
  }
}
