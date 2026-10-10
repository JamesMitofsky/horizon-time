import Foundation

/// Day, golden hour, twilight and night, by where the sun is: day while it's
/// more than 6° above the horizon, golden hour from there down to the
/// horizon, twilight from there down to the end of nautical twilight, 12°
/// below it, and night under that. The boundaries are where `SunCalc` takes
/// its crossings — Horizon Time's own sunrise and sunset, and `getTimes`'
/// golden hour and nautical dawn and dusk — so golden hour gives way to
/// twilight exactly at the crossings the timeline marks.
///
/// The light turns on both sides of a crossing, then, but not evenly: the
/// sun takes as long as it really does to cover each stretch. In Lyon in
/// October that's about 40 minutes of golden hour and an hour of twilight;
/// near the poles each runs for hours, a summer night where the sun never
/// sinks 12° is all twilight, and a winter's day where it never climbs 6° is
/// all golden hour.
public enum Daylight {
  public enum Phase: Hashable, Sendable {
    case day, goldenHour, twilight, night
  }

  /// A stretch of time in one phase.
  public struct Zone: Hashable, Sendable {
    public let phase: Phase
    public let interval: DateInterval
  }

  /// Each phase but night, from the top, with the elevation the sun has to
  /// be above for it.
  private static let floors: [(phase: Phase, angle: Double)] = [
    (.day, SunCalc.goldenHourAngle),
    (.goldenHour, SunCalc.sunriseAngle),
    (.twilight, SunCalc.nauticalAngle),
  ]

  /// The phase at `instant`.
  public static func phase(at instant: Date, _ coordinates: HorizonCoordinates) -> Phase {
    let elevation = SunCalc.altitude(
      atMs: epochMs(instant), latitude: coordinates.latitude, longitude: coordinates.longitude)
    return floors.first { elevation > $0.angle }?.phase ?? .night
  }

  /// `interval` cut into its phases, in order, each ending where the next
  /// begins; none for an empty interval.
  public static func zones(over interval: DateInterval, _ coordinates: HorizonCoordinates) -> [Zone] {
    let start = epochMs(interval.start)
    let end = epochMs(interval.end)
    // Every crossing of any floor on the solar days the interval touches,
    // with a day to spare either side: wherever the phase can change.
    var cuts = Set<Double>()
    for day in stride(from: start - SunCalc.dayMs, through: end + SunCalc.dayMs, by: SunCalc.dayMs) {
      for (_, angle) in floors {
        let times = SunCalc.crossings(
          atMs: day, latitude: coordinates.latitude, longitude: coordinates.longitude, angle: angle)
        for cut in [times.rise, times.set].compactMap({ $0 }) where start < cut && cut < end {
          cuts.insert(cut)
        }
      }
    }
    let edges = [start] + cuts.sorted() + [end]
    var zones: [Zone] = []
    for (from, to) in zip(edges, edges.dropFirst()) where from < to {
      // Between two crossings the phase holds, so its middle tells it.
      let phase = phase(at: instant(ms: (from + to) / 2), coordinates)
      if let last = zones.last, last.phase == phase {
        zones[zones.count - 1] = Zone(
          phase: phase, interval: DateInterval(start: last.interval.start, end: instant(ms: to)))
      } else {
        zones.append(Zone(phase: phase, interval: DateInterval(start: instant(ms: from), end: instant(ms: to))))
      }
    }
    return zones
  }
}
