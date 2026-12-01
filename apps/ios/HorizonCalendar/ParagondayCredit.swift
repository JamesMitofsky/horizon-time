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

  @ScaledMetric(relativeTo: .title3) private var nameSize: CGFloat = 20
  @ScaledMetric(relativeTo: .title3) private var rowHeight: CGFloat = 34
  @ScaledMetric(relativeTo: .title3) private var logoHeight: CGFloat = 30
  @ScaledMetric(relativeTo: .title3) private var paragondayHeight: CGFloat = 21

  var body: some View {
    VStack(spacing: 0) {
      Text("An artefact of")
        .frame(height: rowHeight)
      ordinaryShapesLink
        .offset(y: 1.5)
        .frame(height: rowHeight)
      Text("in dialogue with")
        .frame(height: rowHeight)
      paragondayLink
        .frame(height: rowHeight)
    }
    .font(.title3)
    // Between the label colour and the secondary grey (the label at 60%).
    // Built from the label colour itself rather than the hierarchical
    // .primary, which a list footer would resolve to its own grey.
    .foregroundStyle(Color.primary.opacity(0.72))
    // Text draws its links in the tint.
    .tint(Self.linkColor)
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
  }

  private var ordinaryShapesLink: some View {
    Link(destination: Self.ordinaryShapesURL) {
      HStack(alignment: .center, spacing: 5) {
        arrowIcon.hidden()
        Image("OrdinaryShapesLogo")
          .resizable()
          .scaledToFit()
          .frame(height: logoHeight)
        arrowIcon
      }
    }
    .accessibilityLabel("Ordinary Shapes")
  }

  private var paragondayLink: some View {
    Link(destination: Self.paragondayURL) {
      HStack(alignment: .center, spacing: 5) {
        arrowIcon.hidden()
        Image("ParagondaySystemsLogo")
          .resizable()
          .scaledToFit()
          .frame(height: paragondayHeight)
          .foregroundStyle(Self.linkColor)
        arrowIcon
      }
    }
    .accessibilityLabel("Paragonday Systems")
  }

  private var arrowIcon: some View {
    Image(systemName: "arrow.up.right")
      .font(.system(size: nameSize * 0.85))
      .foregroundStyle(.tertiary)
  }
}
