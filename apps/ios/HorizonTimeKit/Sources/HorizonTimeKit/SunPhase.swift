import Foundation

/// One half of a sun cycle: daytime, sunrise to sunset, or nighttime, sunset
/// to the next sunrise. The iOS widgets' ring and wave, and the watch face's
/// ring, are drawn through it.
public struct SunPhase: Hashable, Sendable {
  public let start: Date
  public let end: Date
  public let startCrossing: HorizonCrossing
  public let endCrossing: HorizonCrossing

  /// The half of `cycle` that `date` falls in. A date at sunset starts the
  /// night, as the reading there is `0:00 pastset`.
  public init(_ cycle: SunCycle, at date: Date) {
    let isDaytime = date < cycle.sunset
    start = isDaytime ? cycle.sunrise : cycle.sunset
    end = isDaytime ? cycle.sunset : cycle.nextSunrise
    startCrossing = isDaytime ? .sunrise : .sunset
    endCrossing = isDaytime ? .sunset : .sunrise
  }

  /// The phase `date` falls in at a place, or nil where no sun cycle holds
  /// it, as in polar day or night.
  public static func containing(_ date: Date, _ coordinates: HorizonCoordinates) -> SunPhase? {
    SunCycle.containing(date, coordinates).map { SunPhase($0, at: date) }
  }

  /// Sunrise to sunset.
  public var isDaytime: Bool { startCrossing == .sunrise }

  /// How far through the phase `date` is, 0–1.
  public func progress(at date: Date) -> Double {
    min(max(date.timeIntervalSince(start) / end.timeIntervalSince(start), 0), 1)
  }
}
