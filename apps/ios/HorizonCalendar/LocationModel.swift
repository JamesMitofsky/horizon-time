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
  /// Whether a fix has failed with no place yet to fall back on, so the
  /// person is told rather than left waiting. It's tried again meanwhile.
  private(set) var isLost = false

  @ObservationIgnored private let manager = CLLocationManager()
  @ObservationIgnored private let defaults: UserDefaults
  @ObservationIgnored private var retry: Task<Void, Never>?
  @ObservationIgnored private var failures = 0

  /// Closer than this, a new fix isn't worth recomputing the day for. A fix
  /// that's less sure of itself than this is held to its own uncertainty
  /// instead, so its error alone never reads as a move.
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
    if access == .granted { manager.requestLocation() }
  }

  private func update(_ status: CLAuthorizationStatus) {
    access = Self.access(status)
    refresh()
  }

  private func update(_ location: CLLocation) {
    // A negative accuracy means the coordinate isn't valid.
    guard location.horizontalAccuracy >= 0 else { return failed() }
    retry?.cancel()
    retry = nil
    failures = 0
    isLost = false
    if let coordinates {
      let previous = CLLocation(latitude: coordinates.latitude, longitude: coordinates.longitude)
      let threshold = max(Self.meaningfulMoveMeters, location.horizontalAccuracy)
      guard location.distance(from: previous) >= threshold else { return }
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
  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    MainActor.assumeIsolated { failed() }
  }

  /// With no place to fall back on, nothing shows until a fix comes, and
  /// `requestLocation` makes one attempt: try again, less often each time,
  /// up to once a minute, until one does.
  private func failed() {
    guard coordinates == nil, access == .granted else { return }
    isLost = true
    failures += 1
    let delay = min(60, 5 << min(failures - 1, 4))
    retry?.cancel()
    retry = Task { [weak self] in
      try? await Task.sleep(for: .seconds(delay))
      guard !Task.isCancelled else { return }
      self?.refresh()
    }
  }
}
