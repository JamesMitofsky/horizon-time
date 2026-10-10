import CoreLocation
import HorizonTimeKit
import Observation
import WidgetKit

/// Where the person is, roughly: sunrise moves about four minutes per degree
/// of longitude, so the reduced-accuracy location iOS offers by default (a few
/// kilometres) is plenty, and is all the app asks for.
///
/// The last place is kept across launches, so the calendar opens straight
/// away and still works where no fix arrives. It's kept where the widget can
/// read it too, which is told whenever it moves.
@MainActor @Observable
final class LocationModel: NSObject, CLLocationManagerDelegate {
  enum Access {
    case undetermined
    case granted
    case denied
  }

  private(set) var coordinates: HorizonCoordinates?
  private(set) var access: Access = .undetermined
  /// Whether the last request for a fix failed, which matters only while
  /// there's no place to fall back on: then the app says so, rather than
  /// waiting for a fix that may never come. A Mac with Wi-Fi off, for one,
  /// has no way to find itself.
  private(set) var fixFailed = false

  @ObservationIgnored private let manager = CLLocationManager()
  @ObservationIgnored private let defaults: UserDefaults

  /// Closer than this, a new fix isn't worth recomputing the day for.
  private static let meaningfulMoveMeters = 1_000.0

  /// `legacy` is where the place was kept before the widget shared it.
  init(defaults: UserDefaults = .horizonShared, legacy: UserDefaults = .standard) {
    self.defaults = defaults
    let shared = HorizonCoordinates.saved(in: defaults)
    coordinates = shared ?? HorizonCoordinates.migrated(to: defaults, from: legacy)
    super.init()
    // A widget added before the place was shared has been waiting for one.
    if shared == nil, coordinates != nil { WidgetCenter.shared.reloadAllTimelines() }
    // Read after super.init, since it's a property of self. Setting the
    // delegate also reports the status, but not necessarily before the first
    // render.
    access = Self.access(manager.authorizationStatus)
    manager.desiredAccuracy = kCLLocationAccuracyReduced
    manager.delegate = self
  }

  func requestAccess() {
    if access == .undetermined { manager.requestWhenInUseAuthorization() }
  }

  /// Asks for a fresh fix, e.g. when the app comes to the front.
  func refresh() {
    guard access == .granted else { return }
    fixFailed = false
    manager.requestLocation()
  }

  private func update(_ status: CLAuthorizationStatus) {
    access = Self.access(status)
    refresh()
  }

  private func update(_ location: CLLocation) {
    fixFailed = false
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
    // The Mac has no "while using the app": an app it lets use location is
    // authorized always.
    #if os(iOS)
      case .authorizedWhenInUse: return .granted
    #endif
    case .authorizedAlways: return .granted
    case .notDetermined: return .undetermined
    default: return .denied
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
  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    MainActor.assumeIsolated { fixFailed = true }
  }
}
