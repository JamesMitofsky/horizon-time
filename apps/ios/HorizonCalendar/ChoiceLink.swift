import SwiftUI

/// A form row naming what's chosen, which opens a list of the choices,
/// searchable unless it's said not to be. For use inside a navigation stack.
struct ChoiceLink<Value: Hashable>: View {
  struct Choice: Identifiable {
    let value: Value
    let name: String
    /// A dot before the name, for choices told apart by colour.
    var color: Color?
    var id: Value { value }
  }

  let title: String
  let choices: [Choice]
  @Binding var selection: Value
  /// Off for a few choices that read at a glance.
  var isSearchable = true

  var body: some View {
    NavigationLink {
      ChoiceList(
        title: title, choices: choices, selection: $selection, isSearchable: isSearchable)
    } label: {
      LabeledContent(title) {
        if let chosen = choices.first(where: { $0.value == selection }) {
          ChoiceName(choice: chosen)
        }
      }
    }
  }
}

private struct ChoiceName<Value: Hashable>: View {
  let choice: ChoiceLink<Value>.Choice

  var body: some View {
    HStack(spacing: 6) {
      if let color = choice.color {
        Circle()
          .fill(color)
          .frame(width: 10, height: 10)
          .accessibilityHidden(true)
      }
      Text(choice.name)
    }
  }
}

private struct ChoiceList<Value: Hashable>: View {
  let title: String
  let choices: [ChoiceLink<Value>.Choice]
  @Binding var selection: Value
  let isSearchable: Bool

  @Environment(\.dismiss) private var dismiss
  @State private var query = ""

  private var matches: [ChoiceLink<Value>.Choice] {
    query.isEmpty ? choices : choices.filter { $0.name.localizedStandardContains(query) }
  }

  var body: some View {
    List(matches) { choice in
      Button {
        selection = choice.value
        dismiss()
      } label: {
        HStack {
          ChoiceName(choice: choice)
            // The colour itself: `.primary` in a button follows its tint.
            .foregroundStyle(Color.primary)
          Spacer()
          if choice.value == selection {
            Image(systemName: "checkmark")
              .accessibilityHidden(true)
          }
        }
      }
      .accessibilityAddTraits(choice.value == selection ? .isSelected : [])
    }
    .overlay {
      if matches.isEmpty { ContentUnavailableView.search(text: query) }
    }
    .searchable(
      if: isSearchable, text: $query, placement: .navigationBarDrawer(displayMode: .always))
    .navigationTitle(title)
    .navigationBarTitleDisplayMode(.inline)
  }
}

extension View {
  /// `searchable`, where `isSearchable` says so.
  @ViewBuilder
  fileprivate func searchable(
    if isSearchable: Bool, text: Binding<String>, placement: SearchFieldPlacement
  ) -> some View {
    if isSearchable { searchable(text: text, placement: placement) } else { self }
  }
}
