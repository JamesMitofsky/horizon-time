import Foundation

/// The last place the sun was read for, kept so the calendar opens straight
/// away and the widget has a sky to draw before it can find one itself.
///
/// The app and its widget are separate processes, so the place lives in the
/// defaults of the App Group they share (`UserDefaults.horizonShared`). The
/// app kept it in its own defaults before the widget existed, so it reads
/// from there once when the shared ones are empty (`migrated`).
extension HorizonCoordinates {
  public static let appGroup = "group.com.ordinaryshapes.horizoncalendar"

  private static let latitudeKey = "lastLatitude"
  private static let longitudeKey = "lastLongitude"

  /// The place saved in `defaults`, or nil if none is.
  public static func saved(in defaults: UserDefaults) -> HorizonCoordinates? {
    guard defaults.object(forKey: latitudeKey) != nil, defaults.object(forKey: longitudeKey) != nil
    else { return nil }
    return HorizonCoordinates(
      latitude: defaults.double(forKey: latitudeKey),
      longitude: defaults.double(forKey: longitudeKey))
  }

  /// The place saved in `defaults`, or failing that the one in `legacy`,
  /// which is copied into `defaults` so the next read finds it there.
  public static func migrated(to defaults: UserDefaults, from legacy: UserDefaults)
    -> HorizonCoordinates?
  {
    if let saved = saved(in: defaults) { return saved }
    guard let old = saved(in: legacy) else { return nil }
    old.save(to: defaults)
    return old
  }

  public func save(to defaults: UserDefaults) {
    defaults.set(latitude, forKey: Self.latitudeKey)
    defaults.set(longitude, forKey: Self.longitudeKey)
  }
}

extension UserDefaults {
  /// The defaults the app shares with its widget. Without the App Group
  /// entitlement, as under `swift test`, a suite of that name is still
  /// there, only private to the process.
  public static var horizonShared: UserDefaults {
    UserDefaults(suiteName: HorizonCoordinates.appGroup) ?? .standard
  }
}
