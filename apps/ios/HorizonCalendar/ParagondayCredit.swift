import SwiftUI

/// The credit at the foot of every page of the site
/// (`apps/web/src/components/ParagondayCredit.svelte`), in the same words,
/// with the name drawn the way the site draws it: italic, serif, underlined
/// faintly and followed by an arrow. As on the site, the name alone is the
/// link, in teal, on a line of its own close beneath the rest.
/// The site's face is a commercial one licensed for the web, so the name is
/// set in the system serif instead.
struct ParagondayCredit: View {
  private static let url = URL(string: "https://paragonday.systems/")!
  /// #008080.
  private static let linkColor = Color(.sRGB, red: 0, green: 128 / 255, blue: 128 / 255)

  /// The body text's size above it, scaled with it by Dynamic Type.
  @ScaledMetric(relativeTo: .body) private var nameSize: CGFloat = 16

  // A no-break space and a word joiner keep the name and its arrow on one
  // line, as the site's whitespace-nowrap does.
  private var name: Text {
    var name = AttributedString("Paragonday\u{00A0}Systems")
    name[AttributeScopes.FoundationAttributes.LinkAttribute.self] = Self.url
    return Text(name)
      .font(.system(size: nameSize, design: .serif).italic())
      .underline(color: Color(uiColor: .tertiaryLabel))
  }

  var body: some View {
    // Sized with the name it follows, not the line above.
    let arrow = Text(Image(systemName: "arrow.up.right"))
      .font(.system(size: nameSize))
      .foregroundStyle(.tertiary)
    Text("An artifact in dialogue with\n\(name)\u{2060}\(arrow)")
      .font(.body)
      .lineSpacing(5)
      // Between the label colour and the secondary grey (the label at 60%).
      // Built from the label colour itself rather than the hierarchical
      // .primary, which a list footer would resolve to its own grey.
      .foregroundStyle(Color.primary.opacity(0.72))
      // Text draws its links in the tint.
      .tint(Self.linkColor)
      .multilineTextAlignment(.center)
      .frame(maxWidth: .infinity)
  }
}
