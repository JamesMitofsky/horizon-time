import HorizonTimeKit
import SwiftUI

/// An equinox or solstice as the calendar names it where the person is:
/// by the season it begins in their hemisphere, `Spring equinox` in Lyon on
/// the March equinox and `Autumn equinox` in Sydney, with a symbol to match.
struct SeasonMark: Hashable {
  let mark: Seasons.Mark
  let season: Seasons.Season

  init(_ mark: Seasons.Mark, latitude: Double) {
    self.mark = mark
    season = mark.season(atLatitude: latitude)
  }

  /// E.g. `Spring equinox`, `Winter solstice`.
  var name: String {
    let word =
      switch season {
      case .spring: "Spring"
      case .summer: "Summer"
      case .autumn: "Autumn"
      case .winter: "Winter"
      }
    return "\(word) \(mark.isEquinox ? "equinox" : "solstice")"
  }

  /// An equinox as a circle half lit, day and night as long as each other;
  /// a summer solstice as the sun at its fullest, and a winter one at its
  /// least.
  var symbol: String {
    if mark.isEquinox { return "circle.lefthalf.filled" }
    return season == .summer ? "sun.max.fill" : "sun.min.fill"
  }

  /// The mark's symbol, as text, to set in a line beside its name.
  var symbolText: Text { Text(Image(systemName: symbol)) }
}

extension Seasons {
  /// The equinox or solstice in `day`'s own span, if there is one, named
  /// for `coordinates`' hemisphere: the page it's marked on. Its span runs
  /// between the middles of two nights, about a day, so it holds at most
  /// one.
  static func mark(on day: Day, next: Day, _ coordinates: HorizonCoordinates) -> (
    mark: SeasonMark, instant: Date
  )? {
    within(day.timeline(next: next, coordinates)).first.map {
      (mark: SeasonMark($0.mark, latitude: coordinates.latitude), instant: $0.instant)
    }
  }
}

enum SeasonMarkStyle {
  /// Its own colour, apart from the orange of the crossings, the red of now,
  /// and the calendars' colours, which an event takes.
  static let color = Color.purple
}

/// The tag at the end of an equinox's or solstice's line: its symbol, name
/// and clock time on the mark's colour, or in a week's narrow column its
/// symbol alone.
struct SeasonTag: View {
  let season: DayTimeline.Model.SeasonItem
  let isCompact: Bool

  var body: some View {
    Group {
      if isCompact {
        Image(systemName: season.mark.symbol)
          .font(.caption2.weight(.semibold))
          .padding(3)
      } else {
        Text("\(season.mark.symbolText) \(season.mark.name) · \(season.clock)")
          .font(.caption2.weight(.semibold).monospacedDigit())
          .lineLimit(1)
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
      }
    }
    .foregroundStyle(.white)
    .background(SeasonMarkStyle.color, in: .capsule)
    .fixedSize()
  }
}
