import Foundation

/// How light it is outside, from 0 for night to 1 for day, read from the
/// sun's elevation rather than its crossings, so a timeline shaded by it
/// brightens through dawn and dims through dusk instead of switching at
/// sunrise and sunset. Twilight lasts as long as it really does: under an
/// hour at mid-latitudes, hours near the poles, and all day under polar
/// twilight or a sun that never climbs far.
public enum Daylight {
  /// The elevation, in degrees, at and below which it's night: the end of
  /// civil twilight, near where the site's sky reaches its lavender
  /// keyframe (`apps/web/src/lib/sky.ts`).
  public static let nightElevation = -7.0
  /// The elevation, in degrees, from which it's day: the end of the golden
  /// hour, where the site's sky takes on its daytime colours.
  public static let dayElevation = 4.0

  /// The sun's apparent elevation at `instant`, in degrees above the
  /// horizon, refraction included.
  public static func elevation(at instant: Date, _ coordinates: HorizonCoordinates) -> Double {
    SunCalc.altitude(
      atMs: instant.timeIntervalSince1970 * 1000, latitude: coordinates.latitude,
      longitude: coordinates.longitude)
  }

  /// How light it is at `instant`, 0 through 1: eased between
  /// `nightElevation` and `dayElevation`, so it leaves night and arrives at
  /// day gently rather than with a corner.
  public static func level(at instant: Date, _ coordinates: HorizonCoordinates) -> Double {
    let t = (elevation(at: instant, coordinates) - nightElevation) / (dayElevation - nightElevation)
    let s = min(max(t, 0), 1)
    return s * s * (3 - 2 * s)
  }

  public struct Sample: Hashable, Sendable {
    public let instant: Date
    public let level: Double
  }

  /// How light it is across `interval`, sampled every `step` from its start
  /// and at its end, for a gradient to join up with straight lines. A sample
  /// with the same level on both sides of it adds nothing to that, so
  /// through full day and full night only the ends of each stretch are kept.
  public static func samples(
    over interval: DateInterval, _ coordinates: HorizonCoordinates, every step: TimeInterval = 5 * 60
  ) -> [Sample] {
    precondition(step > 0)
    var instants = stride(from: 0, to: interval.duration, by: step).map {
      interval.start.addingTimeInterval($0)
    }
    instants.append(interval.end)
    let all = instants.map { Sample(instant: $0, level: level(at: $0, coordinates)) }
    return all.indices.filter { i in
      i == 0 || i == all.count - 1 || !(all[i - 1].level == all[i].level && all[i].level == all[i + 1].level)
    }.map { all[$0] }
  }
}
