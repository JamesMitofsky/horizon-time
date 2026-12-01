import SwiftUI

/// The credit at the foot of every page of the site
/// (`apps/web/src/components/ParagondayCredit.svelte`), in the same words,
/// with the name drawn the way the site draws it: italic, serif, underlined
/// faintly and followed by an arrow. As on the site, the name alone is the
/// link, in teal, on a line of its own close beneath the rest.
/// The site's face is a commercial one licensed for the web, so the name is
/// set in the system serif instead.
struct ParagondayCredit: View {
  private static let ordinaryShapesURL = URL(string: "https://ordinaryshapes.com/")!
  private static let paragondayURL = URL(string: "https://paragonday.systems/")!
  /// #008080.
  private static let linkColor = Color(.sRGB, red: 0, green: 128 / 255, blue: 128 / 255)

  /// The body text's size above it, scaled with it by Dynamic Type.
  @ScaledMetric(relativeTo: .body) private var nameSize: CGFloat = 16
  @ScaledMetric(relativeTo: .body) private var logoHeight: CGFloat = 30
  @ScaledMetric(relativeTo: .body) private var paragondayHeight: CGFloat = 14

  var body: some View {
    VStack(spacing: 12) {
      HStack(alignment: .center, spacing: 6) {
        Text("An artefact of")
        Link(destination: Self.ordinaryShapesURL) {
          HStack(alignment: .center, spacing: 3) {
            Image("OrdinaryShapesLogo")
              .resizable()
              .scaledToFit()
              .frame(height: logoHeight)
              .padding(.leading, 3)
              .offset(y: 1.5)
            Image(systemName: "arrow.up.right")
              .font(.system(size: nameSize * 0.85))
              .foregroundStyle(.tertiary)
          }
        }
        .accessibilityLabel("Ordinary Shapes")
      }
      HStack(alignment: .center, spacing: 6) {
        Text("in dialogue with")
        Link(destination: Self.paragondayURL) {
          HStack(alignment: .center, spacing: 3) {
            Image("ParagondaySystemsLogo")
              .resizable()
              .scaledToFit()
              .frame(height: paragondayHeight)
              .foregroundStyle(Self.linkColor)
              .offset(y: 1)
            Image(systemName: "arrow.up.right")
              .font(.system(size: nameSize * 0.85))
              .foregroundStyle(.tertiary)
          }
        }
        .accessibilityLabel("Paragonday Systems")
      }
    }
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
