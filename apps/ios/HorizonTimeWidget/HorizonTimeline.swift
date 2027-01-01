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

  /// When the readings next count from or to other crossings, or either's text
  /// changes in length. Nil without a reading. In between, the system runs
  /// them.
  var turnsAt: Date? {
    guard let reading, let flipside else { return nil }
    return ([handover(reading, flipside)] + [reading, flipside].flatMap(lengthMarks))
      .filter { $0 > date }.min()
  }

  /// Just past the phase's midpoint, where the two trade places, and at its
  /// end, where both start over.
  private func handover(_ reading: HorizonTime, _ flipside: HorizonTime) -> Date {
    guard reading.direction == .elapsed else { return reading.crossing }
    let half =
      (reading.crossing.timeIntervalSince1970 + flipside.crossing.timeIntervalSince1970) / 2
    return Date(timeIntervalSince1970: ((half * 1000).rounded(.down) + 1) / 1000)
  }

  /// Ten minutes, an hour and ten hours after the crossing, or just inside
  /// them before it: a second inside ten minutes, since the system's timer
  /// rounds a count down up.
  private func lengthMarks(_ time: HorizonTime) -> [Date] {
    switch time.direction {
    case .elapsed: [600, 3600, 36000].map { time.crossing.addingTimeInterval($0) }
    case .countdown: [599, 3599.999, 35999.999].map { time.crossing.addingTimeInterval(-$0) }
    }
  }

  /// Both readings for VoiceOver, e.g. `5 hours, 18 minutes past sunset,
  /// 7 hours, 11 minutes until sunrise`. Nil without a reading.
  var spoken: String? {
    guard let reading else { return nil }
    return [reading.spoken, flipside?.spoken].compactMap { $0 }.joined(separator: ", ")
  }
}

struct HorizonProvider: TimelineProvider {
  /// Where the widget gallery shows the widget's look before the person's
  /// own place is known.
  static let samplePlace = HorizonCoordinates(latitude: 45.76, longitude: 4.84)

  /// How far ahead each timeline runs: well past when the next is asked for,
  /// since the system brings that when it suits it, hours late if need be, and
  /// until then the widget has only these entries.
  private static let span: TimeInterval = 12 * 60 * 60

  /// How soon the next timeline is asked for. Each counts against the
  /// widget's daily budget, and is its chance to notice the person has moved.
  private static let renewal: TimeInterval = 2 * 60 * 60

  /// How often the sky is redrawn. Apple asks for entries at least five
  /// minutes apart, and every one is drawn ahead of time, in little memory.
  private static let skyStep: TimeInterval = 10 * 60

  /// How soon a widget with no place looks again. The app also reloads it
  /// as soon as it finds one.
  private static let placeRetry: TimeInterval = 60 * 60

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
    Task {
      let place = await WidgetPlace.find()
      reply.send(Self.timeline(from: .now, place: place))
    }
  }

  /// An entry at each step of the sky and each turn of the readings. None is
  /// there for the time itself, which the system runs (`HorizonTime.count`),
  /// so it goes on being right however late the next timeline is.
  static func timeline(from start: Date, place: HorizonCoordinates?) -> Timeline<HorizonEntry> {
    guard let place else {
      return Timeline(
        entries: [HorizonEntry(date: start, place: nil)],
        policy: .after(start.addingTimeInterval(placeRetry)))
    }
    let end = start.addingTimeInterval(span)
    var entries: [HorizonEntry] = []
    var date = start
    while date < end {
      let entry = HorizonEntry(date: date, place: place)
      entries.append(entry)
      let step = date.addingTimeInterval(skyStep)
      // Always onward, whatever the rounding of an instant to milliseconds.
      let turn = entry.turnsAt ?? step
      date = turn > date ? min(turn, step) : step
    }
    return Timeline(entries: entries, policy: .after(start.addingTimeInterval(renewal)))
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
