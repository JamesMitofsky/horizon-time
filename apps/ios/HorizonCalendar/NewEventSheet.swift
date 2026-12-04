import HorizonTimeKit
import SwiftUI
import UIKit

/// The sheet a new event is entered in, with its times in Horizon Time. The
/// app's own, since the system's event editor only reads the clock.
struct NewEventSheet: View {
  let coordinates: HorizonCoordinates
  @Environment(CalendarStore.self) private var store
  @Environment(\.dismiss) private var dismiss
  @State private var event: NewEvent
  /// The sheet as it opened, to tell whether there's anything to lose.
  @State private var untouched: NewEvent
  /// The end whose wheels are open.
  @State private var openWheel: End?
  @State private var asksToDiscard = false
  @State private var failure: String?
  @FocusState private var isTitleFocused: Bool

  private enum End {
    case start, finish
  }

  init(interval: DateInterval, calendarID: String?, coordinates: HorizonCoordinates) {
    self.coordinates = coordinates
    let new = NewEvent(start: interval.start, end: interval.end, calendarID: calendarID)
    event = new
    untouched = new
  }

  private var isEdited: Bool { event != untouched }
  private var endsBeforeStart: Bool { event.end < event.start }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Title", text: $event.title)
            .focused($isTitleFocused)
          TextField("Location", text: $event.location)
        }
        Section {
          EventTimeRows(
            title: "Starts", instant: start, coordinates: coordinates,
            isOpen: openWheel == .start, onToggle: { toggle(.start) })
          EventTimeRows(
            title: "Ends", instant: $event.end, coordinates: coordinates,
            isOpen: openWheel == .finish, onToggle: { toggle(.finish) },
            isInvalid: endsBeforeStart)
        }
        Section {
          ChoiceLink(
            title: "Repeat",
            choices: EventRepeat.allCases.map { .init(value: $0, name: $0.name) },
            selection: $event.repeats)
          if event.repeats != .never {
            Toggle("End Repeat", isOn: endsRepeat)
            if event.repeatsThrough != nil {
              DatePicker(
                "Last Day", selection: lastDay, in: event.start..., displayedComponents: .date)
            }
          }
          if !tetherChoices.isEmpty {
            ChoiceLink(title: "Stays at", choices: tetherChoices, selection: $event.tether)
          }
        } footer: {
          if !tetherChoices.isEmpty {
            Text("What stays the same when this event repeats or moves to another date.")
          }
        }
        Section {
          ChoiceLink(title: "Calendar", choices: calendarChoices, selection: $event.calendarID)
          ChoiceLink(
            title: "Alert",
            choices: EventAlert.allCases.map { .init(value: $0, name: $0.name) },
            selection: $event.alert)
        }
        Section {
          TextField("Notes", text: $event.notes, axis: .vertical)
            .lineLimit(3...)
        }
      }
      .scrollDismissesKeyboard(.interactively)
      .navigationTitle("New Event")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbar }
      .onAppear {
        if !isEdited { isTitleFocused = true }
      }
    }
    // A swipe mustn't lose what's been entered; Cancel asks first.
    .interactiveDismissDisabled(isEdited)
    .alert(
      "Couldn’t Save",
      isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(failure ?? "")
    }
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button("Cancel", systemImage: "xmark") {
        if isEdited { asksToDiscard = true } else { dismiss() }
      }
      .labelStyle(.iconOnly)
      .confirmationDialog("Discard this event?", isPresented: $asksToDiscard) {
        Button("Discard Changes", role: .destructive) { dismiss() }
      }
    }
    ToolbarItem(placement: .confirmationAction) {
      Button("Add", systemImage: "checkmark", action: save)
        .labelStyle(.iconOnly)
        .disabled(endsBeforeStart)
    }
  }

  /// Moving the start takes the end with it, the same length later.
  private var start: Binding<Date> {
    Binding(
      get: { event.start },
      set: { new in
        let length = max(0, event.end.timeIntervalSince(event.start))
        event.start = new
        event.end = new.addingTimeInterval(length)
      })
  }

  private var endsRepeat: Binding<Bool> {
    Binding(
      get: { event.repeatsThrough != nil },
      set: { ends in
        event.repeatsThrough =
          ends ? Calendar.current.date(byAdding: .month, value: 1, to: event.start) : nil
      })
  }

  private var lastDay: Binding<Date> {
    Binding(get: { event.repeatsThrough ?? event.start }, set: { event.repeatsThrough = $0 })
  }

  /// The ways to hold this start to the sun, each worded for it, e.g.
  /// `30 min before solar noon`, then the clock. None where the sun doesn't
  /// cross the horizon.
  private var tetherChoices: [ChoiceLink<SunTether?>.Choice] {
    let sun: [ChoiceLink<SunTether?>.Choice] = SunTether.allCases.compactMap { tether in
      SunAnchor.capture(event.start, tether: tether, coordinates).map {
        .init(value: tether, name: $0.anchor.summary)
      }
    }
    return sun.isEmpty ? [] : sun + [.init(value: nil, name: "Clock time")]
  }

  private var calendarChoices: [ChoiceLink<String?>.Choice] {
    store.calendars.filter(\.allowsContentModifications).map {
      .init(value: $0.calendarIdentifier, name: $0.title, color: $0.color)
    }
  }

  private func toggle(_ end: End) {
    isTitleFocused = false
    // The keyboard of any other field too.
    UIApplication.shared.sendAction(
      #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    withAnimation { openWheel = openWheel == end ? nil : end }
  }

  private func save() {
    do {
      try store.save(event, at: coordinates)
      dismiss()
    } catch {
      failure = error.localizedDescription
    }
  }
}
