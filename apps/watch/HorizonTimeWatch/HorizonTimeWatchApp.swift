import SwiftUI

@main
struct HorizonTimeWatchApp: App {
  @State private var location = LocationModel()
  @Environment(\.scenePhase) private var scenePhase

  var body: some Scene {
    WindowGroup {
      FaceView()
        .environment(location)
        // Rounded throughout, as the iOS app is, labels and notes included.
        .fontDesign(.rounded)
    }
    .onChange(of: scenePhase) { _, phase in
      // Each time the wrist raises the app, since the person may have
      // travelled since.
      guard phase == .active else { return }
      location.refresh()
    }
  }
}
