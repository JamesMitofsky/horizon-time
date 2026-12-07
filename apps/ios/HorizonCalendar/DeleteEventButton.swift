import EventKit
import SwiftUI

/// A form's Delete Event, which asks first: of a repeat, whether it's this
/// occurrence or every one from it on, as Calendar asks. Used by the event's
/// details and by the sheet that edits it.
struct DeleteEventButton: View {
  let event: EKEvent
  /// Whether `event` is an occurrence of a repeat.
  let isOccurrence: Bool
  /// Called once it's deleted.
  let onDeleted: () -> Void

  @Environment(CalendarStore.self) private var store
  @State private var asks = false
  @State private var failure: String?

  var body: some View {
    Button("Delete Event", role: .destructive) { asks = true }
      .frame(maxWidth: .infinity)
      .confirmationDialog(
        isOccurrence ? "This is a repeating event." : "Are you sure you want to delete this event?",
        isPresented: $asks, titleVisibility: .visible
      ) {
        if isOccurrence {
          Button("Delete This Event Only", role: .destructive) { delete(.thisEvent) }
          Button("Delete All Future Events", role: .destructive) { delete(.futureEvents) }
        } else {
          Button("Delete Event", role: .destructive) { delete(.thisEvent) }
        }
      }
      .alert(
        "Couldn’t Delete",
        isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(failure ?? "")
      }
  }

  private func delete(_ span: EKSpan) {
    do {
      try store.delete(event, span: span)
      onDeleted()
    } catch {
      failure = error.localizedDescription
    }
  }
}
