import EventKit
import HorizonTimeKit
import SwiftUI

/// Asks, once a new event is saved, what should stay the same when it repeats
/// or moves to another date. Each answer is worded for this event, e.g.
/// `30 min before solar noon`.
struct TetherPrompt: ViewModifier {
  @Binding var event: EKEvent?
  let coordinates: HorizonCoordinates
  let store: CalendarStore

  private struct Choice: Identifiable {
    let tether: SunTether
    let anchor: SunAnchor
    var id: SunTether { tether }
  }

  /// The ways to hold this event to the sun, leaving out any that would hold
  /// the very same thing as one before it. None for an all-day event, or where
  /// the sun doesn't cross the horizon.
  private var choices: [Choice] {
    guard let event, !event.isAllDay else { return [] }
    var choices: [Choice] = []
    for tether in SunTether.allCases {
      guard let anchor = SunAnchor.capture(event.startDate, tether: tether, coordinates)?.anchor,
        !choices.contains(where: { $0.anchor.position == anchor.position })
      else { continue }
      choices.append(Choice(tether: tether, anchor: anchor))
    }
    return choices
  }

  func body(content: Content) -> some View {
    let choices = choices
    content
      .alert(
        "Keep to the Sun?",
        isPresented: Binding(
          get: { !choices.isEmpty },
          set: { if !$0 { event = nil } }
        )
      ) {
        ForEach(choices) { choice in
          Button(choice.anchor.summary) {
            if let event { store.tether(event, by: choice.tether, at: coordinates) }
          }
        }
        Button("Clock time", role: .cancel) {}
      } message: {
        Text("What should stay the same when this event repeats or moves to another date?")
      }
      // Nothing to ask, so nothing is waiting on an answer.
      .onChange(of: event) {
        if event != nil, self.choices.isEmpty { event = nil }
      }
  }
}
