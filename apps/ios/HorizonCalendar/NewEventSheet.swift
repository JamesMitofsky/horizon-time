import EventKit
import HorizonTimeKit
import SwiftUI
import UIKit

/// The sheet an event is entered in, with its times in Horizon Time: a new
/// one, or one in the calendar opened for editing. The app's own, since the
/// system's event editor only reads the clock.
struct NewEventSheet: View {
  /// How the sheet closed, for whoever presented it.
  enum Outcome {
    case cancelled, saved, deleted
  }

  /// Where the sun is read: where the person is for a new event, and where
  /// an edited one was tethered, so what it's tied to reads as it was set.
  let coordinates: HorizonCoordinates
  /// The event being edited, nil for a new one.
  private let editing: EKEvent?
  /// Whether the event being edited is an occurrence of a repeat, which a
  /// change can be made to alone or from it on.
  private let isOccurrence: Bool
  /// Called instead of dismissing, for the event's details to hear how the
  /// editor closed: a deleted event closes them too.
  private let onFinish: ((Outcome) -> Void)?
  @Environment(CalendarStore.self) private var store
  @Environment(\.dismiss) private var dismiss
  @State private var event: NewEvent
  /// The sheet as it opened, to tell whether there's anything to lose.
  @State private var untouched: NewEvent
  /// The end whose wheels are open.
  @State private var openWheel: End?
  @State private var asksToDiscard = false
  /// Asked of a repeat, which occurrences a save is for.
  @State private var asksSaveSpan = false
  @State private var failure: String?
  /// Whether the failure is of a save that got through all the same, but
  /// for its repeat, so the sheet closes once it's been read.
  @State private var savedDespiteFailure = false
  @FocusState private var isTitleFocused: Bool

  private enum End {
    case start, finish
  }

  init(interval: DateInterval, calendarID: String?, coordinates: HorizonCoordinates) {
    self.coordinates = coordinates
    editing = nil
    isOccurrence = false
    onFinish = nil
    let new = NewEvent(start: interval.start, end: interval.end, calendarID: calendarID)
    event = new
    untouched = new
  }

  /// `event` opened for editing, with the event holding the rule of the
  /// series it's an occurrence of, if any, and what it's kept to, if
  /// anything.
  init(
    editing event: EKEvent, series: EKEvent?, tether: TetheredEvent?,
    coordinates: HorizonCoordinates, onFinish: @escaping (Outcome) -> Void
  ) {
    self.coordinates = tether?.coordinates ?? coordinates
    editing = event
    isOccurrence = series != nil
    self.onFinish = onFinish
    let opened = NewEvent(
      editing: event, series: series, tether: tether?.anchor.tether, calendar: .current)
    self.event = opened
    untouched = opened
  }

  private var isEdited: Bool { event != untouched }
  private var endsBeforeStart: Bool { event.end < event.start }
  /// Changes that can only be made to the series, from this occurrence on,
  /// not to one occurrence alone.
  private var changesSeries: Bool {
    event.repeats != untouched.repeats || event.repeatsThrough != untouched.repeatsThrough
      || event.tether != untouched.tether || event.calendarID != untouched.calendarID
  }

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
          if !tetherChoices.isEmpty {
            ChoiceLink(
              title: "Tied to", choices: tetherChoices, selection: $event.tether,
              isSearchable: false)
          }
        }
        Section {
          ChoiceLink(
            title: "Repeat",
            choices: EventRepeat.choices(keeping: untouched.repeats).map {
              .init(value: $0, name: $0.name)
            },
            selection: $event.repeats)
          // A custom repeat's end is its own, which the sheet can't rewrite.
          if event.repeats != .never, event.repeats != .custom {
            Toggle("End Repeat", isOn: endsRepeat)
            if event.repeatsThrough != nil {
              DatePicker(
                "Last Day", selection: lastDay, in: event.start..., displayedComponents: .date)
            }
          }
          ChoiceLink(title: "Calendar", choices: calendarChoices, selection: $event.calendarID)
          ChoiceLink(
            title: "Alert",
            choices: EventAlert.choices(keeping: untouched.alert).map {
              .init(value: $0, name: $0.name)
            },
            selection: $event.alert)
        }
        Section {
          TextField("Notes", text: $event.notes, axis: .vertical)
            .lineLimit(3...)
        }
        if let editing {
          Section {
            DeleteEventButton(event: editing, isOccurrence: isOccurrence) { finish(.deleted) }
          }
        }
      }
      .scrollDismissesKeyboard(.interactively)
      .navigationTitle(editing == nil ? "New Event" : "Edit Event")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { toolbar }
      .onAppear {
        if editing == nil, !isEdited { isTitleFocused = true }
      }
    }
    // A swipe mustn't lose what's been entered; Cancel asks first.
    .interactiveDismissDisabled(isEdited)
    .alert(
      "Couldn’t Save",
      isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })
    ) {
      Button("OK", role: .cancel) {
        if savedDespiteFailure { finish(.saved) }
      }
    } message: {
      Text(failure ?? "")
    }
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .cancellationAction) {
      Button("Cancel", systemImage: "xmark") {
        if isEdited { asksToDiscard = true } else { finish(.cancelled) }
      }
      .labelStyle(.iconOnly)
      .confirmationDialog(
        editing == nil ? "Discard this event?" : "Discard your changes?",
        isPresented: $asksToDiscard
      ) {
        Button("Discard Changes", role: .destructive) { finish(.cancelled) }
      }
    }
    ToolbarItem(placement: .confirmationAction) {
      Button(editing == nil ? "Add" : "Done", systemImage: "checkmark") {
        if isOccurrence, isEdited { asksSaveSpan = true } else { save(span: .futureEvents) }
      }
      .labelStyle(.iconOnly)
      .disabled(endsBeforeStart)
      .confirmationDialog(
        "This is a repeating event.", isPresented: $asksSaveSpan, titleVisibility: .visible
      ) {
        // A change to the repeat, the calendar or what it's tied to is the
        // series', so isn't offered for one occurrence alone.
        if !changesSeries {
          Button("Save for This Event Only") { save(span: .thisEvent) }
        }
        Button("Save for Future Events") { save(span: .futureEvents) }
      } message: {
        if changesSeries {
          Text("This change applies to this and all future events.")
        }
      }
    }
  }

  /// Moving the start takes the end with it, the same length later, and
  /// the repeat's last day too where it's moved past it: that picker is
  /// bounded by the start only as it's open.
  private var start: Binding<Date> {
    Binding(
      get: { event.start },
      set: { new in
        let length = max(0, event.end.timeIntervalSince(event.start))
        event.start = new
        event.end = new.addingTimeInterval(length)
        let calendar = Calendar.current
        if let through = event.repeatsThrough,
          calendar.startOfDay(for: through) < calendar.startOfDay(for: new)
        {
          event.repeatsThrough = new
        }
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

  /// The ways to hold this start to the sun, each named for what's held
  /// rather than how much, e.g. `Distance to solar noon`. The clock is
  /// offered only to an event that's already kept to it, such as one made
  /// in another app, so the row says what it is. None where the sun doesn't
  /// cross the horizon, or where the event has attendees, since keeping it
  /// to the sun would send them an update with each move (and an event with
  /// them opens on the clock, `CalendarStore.tether(of:)`), or where tethers
  /// can't be kept at all.
  private var tetherChoices: [ChoiceLink<SunTether?>.Choice] {
    guard store.canTether, editing?.hasAttendees != true else { return [] }
    let sun: [ChoiceLink<SunTether?>.Choice] = SunTether.allCases.compactMap { tether in
      SunAnchor.capture(event.start, tether: tether, coordinates).map {
        .init(value: tether, name: $0.anchor.tie)
      }
    }
    guard !sun.isEmpty else { return [] }
    return untouched.tether == nil ? sun + [.init(value: nil, name: "Clock time")] : sun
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

  private func finish(_ outcome: Outcome) {
    if let onFinish { onFinish(outcome) } else { dismiss() }
  }

  /// Adds the new event, or saves the one being edited: for one occurrence of
  /// a repeat alone with `.thisEvent`.
  private func save(span: EKSpan) {
    do {
      if let editing {
        if isEdited {
          try store.update(editing, from: untouched, to: event, span: span, at: coordinates)
        }
      } else {
        try store.save(event, at: coordinates)
      }
      finish(.saved)
    } catch {
      savedDespiteFailure = error is CalendarStore.RepeatNotChanged
      failure = error.localizedDescription
    }
  }

}
