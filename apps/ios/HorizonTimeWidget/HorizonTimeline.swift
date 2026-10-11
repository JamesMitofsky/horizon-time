import CoreLocation
import HorizonTimeKit
import WidgetKit

/// The widget at one moment: Horizon Time where the person is, and the sun
/// cycle it falls in, or what's missing for them.
struct HorizonEntry: TimelineEntry {
  let date: Date
  /// Nil until the app or the widget has found where the person is.
  let place: HorizonCoordinates?
  /// Nil without a place, or where the sun doesn't cross the horizon
  /// around `date`.
  let reading: HorizonTime?
  /// The reading's other half: the same instant counted the other way, to
  /// or from the phase's other crossing. Nil wherever `reading` is.
  let flipside: HorizonTime?
  /// The daytime or nighttime `date` falls in.
  let phase: SunPhase?

  init(date: Date, place: HorizonCoordinates?) {
    self.date = date
    self.place = place
    reading = place.flatMap { HorizonTime.at(date, $0) }
    flipside = place.flatMap { HorizonTime.flipside(at: date, $0) }
    phase = place.flatMap { SunCycle.containing(date, $0) }.map { SunPhase($0, at: date) }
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
}

/// One half of a sun cycle: daytime, sunrise to sunset, or nighttime, sunset
/// to the next sunrise.
struct SunPhase {
  let start: Date
  let end: Date
  let startCrossing: HorizonCrossing
  let endCrossing: HorizonCrossing

  init(_ cycle: SunCycle, at date: Date) {
    let isDaytime = date < cycle.sunset
    start = isDaytime ? cycle.sunrise : cycle.sunset
    end = isDaytime ? cycle.sunset : cycle.nextSunrise
    startCrossing = isDaytime ? .sunrise : .sunset
    endCrossing = isDaytime ? .sunset : .sunrise
  }

  /// How far through the phase `date` is, 0–1.
  func progress(at date: Date) -> Double {
    min(max(date.timeIntervalSince(start) / end.timeIntervalSince(start), 0), 1)
  }
}

struct HorizonProvider: TimelineProvider {
  /// Where the widget gallery shows the widget's look before the person's
  /// own place is known.
  static let samplePlace = HorizonCoordinates(latitude: 45.76, longitude: 4.84)

  /// How far ahead each timeline runs. Its entries cost nothing to keep, but
  /// each new timeline counts against the widget's daily budget, and is the
  /// widget's chance to notice the person has moved.
  private static let span: TimeInterval = 2 * 60 * 60

  /// How often the sky is redrawn where the reading holds still, because
  /// the sun doesn't cross the horizon there.
  private static let skyStep: TimeInterval = 5 * 60

  /// How soon a widget with no place looks again. The app also reloads it
  /// as soon as it finds one.
  private static let placeRetry: TimeInterval = 60 * 60

  /// Whether each timeline also takes an entry on every minute of the clock,
  /// for a widget that shows the clock's time beside the reading: the
  /// reading's own minutes fall wherever the crossing it counts from or to
  /// does, rarely on the clock's.
  var tracksClock = false

  func placeholder(in context: Context) -> HorizonEntry {
    HorizonEntry(date: .now, place: HorizonCoordinates.saved(in: .horizonShared) ?? Self.samplePlace)
  }

  /// From the saved place alone, since a snapshot should come back at once.
  func getSnapshot(in context: Context, completion: @escaping (HorizonEntry) -> Void) {
    let saved = HorizonCoordinates.saved(in: .horizonShared)
    completion(HorizonEntry(date: .now, place: saved ?? (context.isPreview ? Self.samplePlace : nil)))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<HorizonEntry>) -> Void) {
    let reply = Reply(send: completion)
    let tracksClock = self.tracksClock
    Task {
      let place = await WidgetPlace.find()
      reply.send(Self.timeline(from: .now, place: place, tracksClock: tracksClock))
    }
  }

  /// An entry at every instant either reading changes, which is its own
  /// minute tick, not the clock's: counted from or to the crossing it names,
  /// and the flipside's from or to the other one. With `tracksClock`, an
  /// entry on each of the clock's minutes as well.
  static func timeline(
    from start: Date, place: HorizonCoordinates?, tracksClock: Bool = false
  ) -> Timeline<HorizonEntry> {
    // Without a place nothing moves but the clock, until the widget looks
    // for a place again.
    let end = start.addingTimeInterval(place == nil ? placeRetry : span)
    var entries: [HorizonEntry] = []
    var date = start
    while date < end {
      let entry = HorizonEntry(date: date, place: place)
      entries.append(entry)
      var next = place == nil ? end : (entry.changesAt ?? date.addingTimeInterval(skyStep))
      if tracksClock { next = min(next, nextClockMinute(after: date)) }
      date = next
    }
    return Timeline(entries: entries, policy: place == nil ? .after(end) : .atEnd)
  }

  /// The first whole minute on the clock after `date`. Every time zone in
  /// use is a whole number of minutes from UTC, so the clock's minutes are
  /// Unix time's.
  private static func nextClockMinute(after date: Date) -> Date {
    Date(timeIntervalSince1970: ((date.timeIntervalSince1970 / 60).rounded(.down) + 1) * 60)
  }
}

/// A WidgetKit completion handler, to be called once the timeline is found.
/// WidgetKit takes the call from whichever thread and only once, but doesn't
/// mark the handler sendable, so the task that finds the timeline couldn't
/// otherwise take it along.
private struct Reply<Value>: @unchecked Sendable {
  let send: (Value) -> Void
}

/// Where the widget reads the sun: a fresh fix of its own where the person
/// lets widgets use their location, since they may have travelled since the
/// app last ran, and otherwise the place the app last saved.
@MainActor
enum WidgetPlace {
  /// Long enough for a reduced-accuracy fix, which usually comes from what
  /// the system already knows, and short of WidgetKit giving up on the
  /// timeline.
  private static let timeout = Duration.seconds(5)

  static func find() async -> HorizonCoordinates? {
    let defaults = UserDefaults.horizonShared
    guard let fix = await OneShotLocation().fix(timeout: timeout) else {
      return HorizonCoordinates.saved(in: defaults)
    }
    let found = HorizonCoordinates(
      latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude)
    found.save(to: defaults)
    return found
  }
}

/// A single location fix, or nil if location is off for widgets, it fails,
/// or it takes longer than it's given. Made on the main thread, so the
/// manager calls back on it.
@MainActor
private final class OneShotLocation: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var continuation: CheckedContinuation<CLLocation?, Never>?

  func fix(timeout: Duration) async -> CLLocation? {
    // True once the person has allowed the app their location and the
    // widget asks for it (NSWidgetWantsLocation).
    guard manager.isAuthorizedForWidgetUpdates else { return nil }
    manager.desiredAccuracy = kCLLocationAccuracyReduced
    manager.delegate = self
    return await withCheckedContinuation { continuation in
      self.continuation = continuation
      manager.requestLocation()
      Task { @MainActor in
        try? await Task.sleep(for: timeout)
        self.finish(nil)
      }
    }
  }

  /// Answers once: whichever of the fix, the failure and the timeout comes
  /// first.
  private func finish(_ location: CLLocation?) {
    continuation?.resume(returning: location)
    continuation = nil
  }

  nonisolated func locationManager(
    _ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]
  ) {
    let location = locations.last
    MainActor.assumeIsolated { finish(location) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    MainActor.assumeIsolated { finish(nil) }
  }
}
