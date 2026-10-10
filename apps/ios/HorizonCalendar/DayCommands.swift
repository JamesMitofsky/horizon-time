import SwiftUI

/// Today and the days either side from the keyboard, as Calendar has them:
/// ⌘T, ⌘← and ⌘→. On the Mac they're in the menu bar too, and on an iPad
/// they're listed when ⌘ is held.
struct DayCommands: Commands {
  @FocusedValue(\.dayNavigation) private var navigation

  var body: some Commands {
    CommandMenu("Go") {
      Button("Today") { navigation?.today() }
        .keyboardShortcut("t")
        .disabled(navigation?.isShowingToday ?? true)
      Divider()
      Button("Previous Day") { navigation?.previous() }
        .keyboardShortcut(.leftArrow)
        .disabled(navigation == nil)
      Button("Next Day") { navigation?.next() }
        .keyboardShortcut(.rightArrow)
        .disabled(navigation == nil)
    }
  }
}

/// What the day screen in front offers the commands: steps either way, and
/// the way back to today.
struct DayNavigation {
  let previous: @MainActor () -> Void
  let next: @MainActor () -> Void
  let today: @MainActor () -> Void
  /// Whether today is the day in view, so there's nowhere for Today to go.
  let isShowingToday: Bool
}

private struct DayNavigationKey: FocusedValueKey {
  typealias Value = DayNavigation
}

extension FocusedValues {
  /// Published by the day screen for its window, so the commands follow
  /// whichever window is in front.
  var dayNavigation: DayNavigation? {
    get { self[DayNavigationKey.self] }
    set { self[DayNavigationKey.self] = newValue }
  }
}
