import CoreLocation
import HorizonTimeKit
import Observation
import WidgetKit

/// Where the watch is, roughly: sunrise moves about four minutes per degree
/// of longitude, so a reduced-accuracy fix (a few kilometres) is plenty, and
/// is all the app asks for. The iOS app's model, less its migration.
///
/// The last place is kept across launches, so the face shows straight away
/// and still works where no fix arrives. It's kept where the complications
/// can read it too, since a watchOS widget can't take a fix of its own: Apple
/// offers `NSWidgetWantsLocation` and `isAuthorizedForWidgetUpdates` on iOS
/// and macOS only. So the complications are as current as the app's last
/// fix, and are told whenever it moves.
@MainActor @Observable
final class LocationModel: NSObject, CLLocationManagerDelegate {
  enum Access {
    case undetermined
    case granted
    case denied
  }

  private(set) var coordinates: HorizonCoordinates?
  private(set) var access: Access = .undetermined

  @ObservationIgnored private let manager = CLLocationManager()
  @ObservationIgnored private let defaults: UserDefaults

  /// Closer than this, a new fix isn't worth recomputing the day for.
  private static let meaningfulMoveMeters = 1_000.0

  init(defaults: UserDefaults = .horizonShared) {
    self.defaults = defaults
    coordinates = HorizonCoordinates.saved(in: defaults)
    super.init()
    // Read after super.init, since it's a property of self. Setting the
    // delegate also reports the status, but not necessarily before the first
    // render.
    access = Self.access(manager.authorizationStatus)
    manager.desiredAccuracy = kCLLocationAccuracyReduced
    manager.delegate = self
  }

  /// Asks once. The face can't read anything without a place, so it asks
  /// as soon as it opens rather than behind a button.
  func requestAccess() {
    if access == .undetermined { manager.requestWhenInUseAuthorization() }
  }

  /// Asks for a fresh fix, e.g. when the app comes to the front.
  func refresh() {
    if access == .granted { manager.requestLocation() }
  }

  private func update(_ status: CLAuthorizationStatus) {
    access = Self.access(status)
    refresh()
  }

  private func update(_ location: CLLocation) {
    if let coordinates {
      let previous = CLLocation(latitude: coordinates.latitude, longitude: coordinates.longitude)
      guard location.distance(from: previous) >= Self.meaningfulMoveMeters else { return }
    }
    let new = HorizonCoordinates(
      latitude: location.coordinate.latitude, longitude: location.coordinate.longitude)
    coordinates = new
    new.save(to: defaults)
    WidgetCenter.shared.reloadAllTimelines()
  }

  private static func access(_ status: CLAuthorizationStatus) -> Access {
    switch status {
    case .authorizedWhenInUse, .authorizedAlways: .granted
    case .notDetermined: .undetermined
    default: .denied
    }
  }

  // MARK: CLLocationManagerDelegate
  //
  // The manager was made on the main thread, so it calls back on it.

  nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let status = manager.authorizationStatus
    MainActor.assumeIsolated { update(status) }
  }

  nonisolated func locationManager(
    _ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]
  ) {
    guard let location = locations.last else { return }
    MainActor.assumeIsolated { update(location) }
  }

  /// A failed fix keeps the last known place, which is right for sunrise
  /// almost everywhere the person could have got to since.
  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
}
