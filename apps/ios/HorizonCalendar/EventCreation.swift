import HorizonTimeKit
import SwiftUI
import UIKit

/// A new event being placed on the timeline by pressing and holding, then
/// entered in `NewEventSheet` once the finger lifts.
struct EventDraft: Equatable, Identifiable {
  let id: UUID
  /// The calendar day whose column holds the block.
  let date: CalendarDate
  /// The snapped start and end of the block.
  let interval: DateInterval
  /// True while the finger is still down positioning the block; false once
  /// lifted and the new event sheet is open.
  var isDragging: Bool
  /// The calendar colour the new event will default to.
  let color: Color
  /// Abbreviated Horizon Time reading at `interval.start`, e.g. `3:00 PR`.
  let shortHorizon: String?
  /// Full Horizon Time reading at `interval.start`, e.g. `3:00 pastrise`.
  let fullHorizon: String?
  /// Formatted clock time range, e.g. `10:15 – 11:15 AM`.
  let clockRange: String
  /// Short start clock time for compact week columns, e.g. `10:15 AM`.
  let startClock: String
  /// Short weekday for the week view's floating pill, e.g. `Tue`.
  let weekdayShort: String

  static func make(
    id: UUID = UUID(),
    date: CalendarDate,
    interval: DateInterval,
    isDragging: Bool,
    color: Color,
    coordinates: HorizonCoordinates
  ) -> EventDraft {
    let reading = HorizonTime.at(interval.start, coordinates)
    let shortHorizon = reading.map { "\($0.display) \($0.label.short)" }
    let fullHorizon = reading?.text
    let clockRange = (interval.start..<interval.end).formatted(.interval.hour().minute())
    let startClock = clockTime(interval.start)
    let weekdayShort =
      noon(of: date, calendar: .current)?.formatted(.dateTime.weekday(.abbreviated)) ?? ""
    return EventDraft(
      id: id,
      date: date,
      interval: interval,
      isDragging: isDragging,
      color: color,
      shortHorizon: shortHorizon,
      fullHorizon: fullHorizon,
      clockRange: clockRange,
      startClock: startClock,
      weekdayShort: weekdayShort
    )
  }

  /// Moves this draft to a new day or time interval while keeping its identity.
  func moved(to date: CalendarDate, interval: DateInterval, coordinates: HorizonCoordinates) -> EventDraft {
    Self.make(
      id: id,
      date: date,
      interval: interval,
      isDragging: isDragging,
      color: color,
      coordinates: coordinates
    )
  }

  /// Marks the finger lifted so the new event sheet opens for this draft.
  var settled: EventDraft {
    var draft = self
    draft.isDragging = false
    return draft
  }

  /// Subtitle inside a full-width day block, e.g. `3:00 pastrise · 10:15–11:15 AM`.
  var blockSubtitle: String {
    [fullHorizon, clockRange].compactMap { $0 }.joined(separator: " · ")
  }

  /// Compact text for the floating callout pill above the block while dragging.
  func pillText(includesWeekday: Bool) -> String {
    var parts: [String] = []
    if includesWeekday, !weekdayShort.isEmpty { parts.append(weekdayShort) }
    if let shortHorizon { parts.append(shortHorizon) }
    parts.append(clockRange)
    return parts.joined(separator: " · ")
  }
}

/// Haptic feedback for placing and snapping a draft event block.
@MainActor
final class DraftHaptics {
  private let impact = UIImpactFeedbackGenerator(style: .medium)
  private let selection = UISelectionFeedbackGenerator()

  func began() {
    impact.impactOccurred()
    selection.prepare()
  }

  func snapped() {
    selection.selectionChanged()
    selection.prepare()
  }
}

/// Press-and-hold gesture backed by `UILongPressGestureRecognizer` so it
/// activates immediately after the hold without waiting for finger motion,
/// leaves normal vertical scrolling, horizontal paging, tapping and pinching
/// undisturbed before activation, and cleanly claims the touch once active so
/// the scroll views never steal the drag.
struct TimelineLongPress: UIGestureRecognizerRepresentable {
  enum Phase {
    case began
    case changed
    case ended
    case cancelled
  }

  var minimumPressDuration: TimeInterval = 0.35
  var isEnabled: Bool = true
  /// Checked right before the press begins, in the attached view's local
  /// coordinate space (e.g. to ignore presses in the time gutter).
  var shouldBegin: (CGPoint) -> Bool = { _ in true }
  var onChanged: (Phase, CGPoint) -> Void

  func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator {
    Coordinator(converter: converter)
  }

  func makeUIGestureRecognizer(context: Context) -> UILongPressGestureRecognizer {
    let recognizer = UILongPressGestureRecognizer()
    recognizer.minimumPressDuration = minimumPressDuration
    recognizer.allowableMovement = 10
    recognizer.numberOfTouchesRequired = 1
    recognizer.delegate = context.coordinator
    return recognizer
  }

  func updateUIGestureRecognizer(_ recognizer: UILongPressGestureRecognizer, context: Context) {
    if recognizer.isEnabled != isEnabled {
      recognizer.isEnabled = isEnabled
    }
    if recognizer.minimumPressDuration != minimumPressDuration {
      recognizer.minimumPressDuration = minimumPressDuration
    }
    context.coordinator.shouldBegin = shouldBegin
  }

  func handleUIGestureRecognizerAction(_ recognizer: UILongPressGestureRecognizer, context: Context) {
    let location = context.converter.localLocation
    switch recognizer.state {
    case .began:
      onChanged(.began, location)
    case .changed:
      onChanged(.changed, location)
    case .ended:
      onChanged(.ended, location)
    case .cancelled, .failed:
      onChanged(.cancelled, location)
    default:
      break
    }
  }

  @MainActor
  final class Coordinator: NSObject, UIGestureRecognizerDelegate {
    let converter: CoordinateSpaceConverter
    var shouldBegin: (CGPoint) -> Bool = { _ in true }

    init(converter: CoordinateSpaceConverter) {
      self.converter = converter
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
      shouldBegin(converter.localLocation)
    }

    func gestureRecognizer(
      _ gestureRecognizer: UIGestureRecognizer,
      shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
      false
    }
  }
}

/// The placeholder block drawn on the timeline while pressing, dragging, and
/// entering details for a new event.
struct DraftEventBlock: View {
  let draft: EventDraft
  let height: CGFloat
  let isCompact: Bool

  var body: some View {
    HStack(spacing: 0) {
      Rectangle()
        .fill(draft.color)
        .frame(width: isCompact ? 2 : 3)
      VStack(alignment: .leading, spacing: 1) {
        Text("New Event")
          .font(isCompact ? .caption2.weight(.semibold) : .caption.weight(.semibold))
          .lineLimit(1)
        if isCompact {
          if height >= 34 {
            Text(draft.startClock)
              .font(.system(size: 9).monospacedDigit())
              .foregroundStyle(.secondary)
              .lineLimit(1)
          }
        } else if height >= 36 {
          Text(draft.blockSubtitle)
            .font(.caption2.monospacedDigit())
            .foregroundStyle(.secondary)
            .lineLimit(1)
        }
      }
      .padding(.horizontal, isCompact ? 2 : 5)
      .padding(.vertical, isCompact ? 2 : 3)
      Spacer(minLength: 0)
    }
    .frame(maxHeight: .infinity, alignment: .top)
    .background {
      ZStack {
        Color(uiColor: .systemBackground).opacity(0.92)
        draft.color.opacity(draft.isDragging ? 0.28 : 0.22)
      }
    }
    .clipShape(.rect(cornerRadius: isCompact ? 3 : 5))
    .overlay {
      RoundedRectangle(cornerRadius: isCompact ? 3 : 5)
        .strokeBorder(draft.color, lineWidth: draft.isDragging ? 1.5 : 1)
    }
    .shadow(
      color: .black.opacity(draft.isDragging ? 0.22 : 0.10),
      radius: draft.isDragging ? 10 : 4,
      y: draft.isDragging ? 4 : 2
    )
    .scaleEffect(draft.isDragging ? 1.015 : 1.0)
    .animation(.snappy(duration: 0.16), value: draft.isDragging)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

/// Floating time readout shown above the draft block while the user drags it,
/// keeping the snapped Horizon Time and clock range legible clear of the finger.
struct DraftTimePill: View {
  let text: String
  let color: Color

  var body: some View {
    HStack(spacing: 5) {
      Circle()
        .fill(color)
        .frame(width: 7, height: 7)
      Text(text)
        .font(.caption.weight(.semibold).monospacedDigit())
        .lineLimit(1)
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 5)
    .background(.regularMaterial, in: .capsule)
    .overlay {
      Capsule()
        .strokeBorder(color.opacity(0.55), lineWidth: 1)
    }
    .shadow(color: .black.opacity(0.16), radius: 6, y: 2)
    .fixedSize()
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
