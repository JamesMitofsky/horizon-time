import CoreLocation
import HorizonTimeKit
import Observation

/// Where the person is, roughly: sunrise moves about four minutes per degree
/// of longitude, so the reduced-accuracy location iOS offers by default (a few
/// kilometres) is plenty, and is all the app asks for.
///
/// The last place is kept across launches, so the calendar opens straight
/// away and still works where no fix arrives.
@MainActor @Observable
final class LocationModel: NSObject, CLLocationManagerDelegate {
  enum Access {
    case undetermined
    case granted
    case denied
  }

  private(set) var coordinates: HorizonCoordinates?
  private(set) var access: Access = .undetermined

  /// None for a model pinned to one place (`init(fixed:)`).
  @ObservationIgnored private let manager: CLLocationManager?
  @ObservationIgnored private let defaults: UserDefaults

  /// Closer than this, a new fix isn't worth recomputing the day for.
  private static let meaningfulMoveMeters = 1_000.0
  private static let latitudeKey = "lastLatitude"
  private static let longitudeKey = "lastLongitude"

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    if defaults.object(forKey: Self.latitudeKey) != nil {
      coordinates = HorizonCoordinates(
        latitude: defaults.double(forKey: Self.latitudeKey),
        longitude: defaults.double(forKey: Self.longitudeKey))
    }
    let manager = CLLocationManager()
    self.manager = manager
    super.init()
    // Read after super.init, since it's a property of self. Setting the
    // delegate also reports the status, but not necessarily before the first
    // render.
    access = Self.access(manager.authorizationStatus)
    manager.desiredAccuracy = kCLLocationAccuracyReduced
    manager.delegate = self
  }

  #if DEBUG
    /// Pinned to `coordinates` with no location manager, so a preview needs
    /// no location access and never moves.
    init(fixed coordinates: HorizonCoordinates) {
      // Never written to: only a fix from the manager is saved.
      defaults = .standard
      manager = nil
      self.coordinates = coordinates
      access = .granted
      super.init()
    }
  #endif

  func requestAccess() {
    if access == .undetermined { manager?.requestWhenInUseAuthorization() }
  }

  /// Asks for a fresh fix, e.g. when the app comes to the front.
  func refresh() {
    if access == .granted { manager?.requestLocation() }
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
    defaults.set(new.latitude, forKey: Self.latitudeKey)
    defaults.set(new.longitude, forKey: Self.longitudeKey)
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
