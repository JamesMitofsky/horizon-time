import SwiftUI

/// The credit at the foot of every page of the site
/// (`apps/web/src/components/ParagondayCredit.svelte`), in the same words,
/// with the name drawn the way the site draws it: italic, serif, in the
/// primary colour, underlined faintly and followed by an arrow. The site's
/// face is a commercial one licensed for the web, so the name is set in the
/// system serif instead.
struct ParagondayCredit: View {
  private static let url = URL(string: "https://paragonday.systems/")!

  var body: some View {
    // A no-break space and a word joiner keep the name and its arrow on one
    // line, as the site's whitespace-nowrap does.
    let name = Text("Paragonday\u{00A0}Systems")
      .font(.system(.footnote, design: .serif).italic())
      .foregroundStyle(.primary)
      .underline(color: Color(uiColor: .tertiaryLabel))
    let arrow = Text(Image(systemName: "arrow.up.right"))
      .font(.caption2)
      .foregroundStyle(.tertiary)
    // The whole line is the link, a larger target than the name alone.
    Link(destination: Self.url) {
      Text("An artifact in dialogue with \(name)\u{2060}\(arrow)")
        .foregroundStyle(.secondary)
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .accessibilityLabel("An artifact in dialogue with Paragonday Systems")
  }
}
