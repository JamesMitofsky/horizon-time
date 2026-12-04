import Foundation
import XCTest

@testable import HorizonTimeKit

/// Holds the Swift equinoxes and solstices to the specification's own answers
/// in fixtures/seasons.json, generated from packages/horizon-time/src/seasons.ts.
///
/// Instants may differ by a couple of milliseconds, as fixtures/horizon-time.json's
/// may: `cos` can differ by an ulp between V8 and the platform's libm, which
/// can tip a rounding to the whole millisecond.
final class SeasonsFixtureTests: XCTestCase {
  private static let toleranceMs = 2.0

  private struct Fixtures: Decodable {
    struct Year: Decodable {
      let year: Int
      let deltaT: Double
      let marchEquinox: Double
      let juneSolstice: Double
      let septemberEquinox: Double
      let decemberSolstice: Double

      func instant(_ mark: Seasons.Mark) -> Double {
        switch mark {
        case .marchEquinox: marchEquinox
        case .juneSolstice: juneSolstice
        case .septemberEquinox: septemberEquinox
        case .decemberSolstice: decemberSolstice
        }
      }
    }
    struct Hemisphere: Decodable {
      let latitude: Double
      let marchEquinox: String
      let juneSolstice: String
      let septemberEquinox: String
      let decemberSolstice: String

      func season(_ mark: Seasons.Mark) -> String {
        switch mark {
        case .marchEquinox: marchEquinox
        case .juneSolstice: juneSolstice
        case .septemberEquinox: septemberEquinox
        case .decemberSolstice: decemberSolstice
        }
      }
    }

    let years: [Year]
    let seasons: [Hemisphere]
  }

  private static let fixtures: Fixtures = {
    // Found by walking up from this file, as FixtureTests finds its own.
    var directory = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    while directory.path != "/" {
      let candidate = directory.appendingPathComponent("fixtures/seasons.json")
      if let data = try? Data(contentsOf: candidate) {
        return try! JSONDecoder().decode(Fixtures.self, from: data)
      }
      directory.deleteLastPathComponent()
    }
    fatalError("fixtures/seasons.json not found above \(#filePath)")
  }()

  func testInstants() {
    XCTAssertFalse(Self.fixtures.years.isEmpty)
    for year in Self.fixtures.years {
      XCTAssertEqual(Seasons.deltaT(year: year.year), year.deltaT, accuracy: 1e-9, "ΔT in \(year.year)")
      for mark in Seasons.Mark.allCases {
        XCTAssertEqual(
          Seasons.instantMs(year: year.year, mark), year.instant(mark), accuracy: Self.toleranceMs,
          "\(mark) \(year.year)")
      }
    }
  }

  func testSeasonsBegun() {
    for hemisphere in Self.fixtures.seasons {
      for mark in Seasons.Mark.allCases {
        XCTAssertEqual(
          mark.season(atLatitude: hemisphere.latitude).rawValue, hemisphere.season(mark),
          "\(mark) at \(hemisphere.latitude)")
      }
    }
  }

  /// `within` takes its interval's start but not its end, and finds marks
  /// across a change of year.
  func testWithin() {
    let december = Seasons.instant(year: 2026, .decemberSolstice)
    let march = Seasons.instant(year: 2027, .marchEquinox)
    let found = Seasons.within(DateInterval(start: december, end: march))
    XCTAssertEqual(found.map(\.mark), [.decemberSolstice])
    XCTAssertEqual(found.first?.instant, december)
    XCTAssertEqual(
      Seasons.within(DateInterval(start: december.addingTimeInterval(1), end: march.addingTimeInterval(1)))
        .map(\.mark),
      [.marchEquinox])
  }
}
