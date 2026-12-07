import Foundation
import HorizonTimeKit

/// Horizon Time at one instant where the person is, as the face and the
/// complications both show it: the reading, its flipside, and the daytime or
/// nighttime the instant falls in, or what's missing for them.
struct Moment {
  let date: Date
  /// Nil until the app has found where the person is.
  let place: HorizonCoordinates?
  /// Nil without a place, or where the sun doesn't cross the horizon
  /// around `date`.
  let reading: HorizonTime?
  /// The reading's other half: the same instant counted the other way, to
  /// or from the phase's other crossing. Nil wherever `reading` is.
  let flipside: HorizonTime?
  /// The daytime or nighttime `date` falls in, which the ring fills through.
  let phase: SunPhase?

  init(date: Date, place: HorizonCoordinates?) {
    self.date = date
    self.place = place
    reading = place.flatMap { HorizonTime.at(date, $0) }
    flipside = place.flatMap { HorizonTime.flipside(at: date, $0) }
    phase = place.flatMap { SunPhase.containing(date, $0) }
  }

  /// When either reading's text next changes: each ticks on its own minute,
  /// counted from or to its own crossing. Nil without a reading.
  var changesAt: Date? {
    [reading, flipside].compactMap { $0?.changesAt }.min()
  }

  /// Both readings for VoiceOver, e.g. `5 hours, 18 minutes past sunset,
  /// 7 hours, 11 minutes until sunrise`. Nil without a reading.
  var spoken: String? {
    guard let reading else { return nil }
    return [reading.spoken, flipside?.spoken].compactMap { $0 }.joined(separator: ", ")
  }

  /// Where previews, and the complication gallery before the app has found
  /// the person, read the sun: Lyon, as the iOS widget's do.
  static let samplePlace = HorizonCoordinates(latitude: 45.76, longitude: 4.84)
}
