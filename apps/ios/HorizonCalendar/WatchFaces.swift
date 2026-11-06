import ClockKit
import Foundation
import Observation
import SwiftUI
import UIKit
import WatchConnectivity

/// A watch face the app offers to add to the person's Apple Watch: one of
/// Apple's own faces, set up with Horizon Time's complications (the watch
/// app's, `apps/watch`) and exported from the Watch app, since Apple lets no
/// one else draw a face. The site offers the same ones from the same files
/// (`apps/web/src/lib/watch-faces.ts`), which `project.yml` copies in:
/// `watch-faces.json` lists them, and each one's id names its preview
/// (`<id>.webp`) and its face (`<id>.watchface`).
struct WatchFace: Decodable, Identifiable {
  /// The name the face's files share.
  let id: String
  /// Apple's name for the face, e.g. Modular.
  let name: String
  /// Which watches can add it, since some faces are on only some.
  let watches: String

  var file: URL? { Bundle.main.url(forResource: id, withExtension: "watchface") }

  var preview: UIImage? {
    Bundle.main.path(forResource: id, ofType: "webp").flatMap(UIImage.init(contentsOfFile:))
  }

  /// The faces in the bundle's list, in its order. The repository's check
  /// (`scripts/check-watch-faces.mjs`) holds the list to its files.
  static let bundled: [WatchFace] = {
    guard let url = Bundle.main.url(forResource: "watch-faces", withExtension: "json") else {
      assertionFailure("watch-faces.json is missing from the bundle.")
      return []
    }
    do {
      return try JSONDecoder().decode([WatchFace].self, from: Data(contentsOf: url))
    } catch {
      assertionFailure("watch-faces.json can't be read: \(error)")
      return []
    }
  }()
}

/// Whether this iPhone has an Apple Watch paired, which Apple asks be checked
/// before any face is offered: there's nowhere to add one otherwise.
@MainActor @Observable
final class WatchPairing: NSObject, WCSessionDelegate {
  private(set) var isPaired = false

  override init() {
    super.init()
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  private nonisolated func update(_ session: WCSession) {
    // Pairing is only known once the session is active.
    let paired = session.activationState == .activated && session.isPaired
    Task { @MainActor in self.isPaired = paired }
  }

  // MARK: WCSessionDelegate

  nonisolated func session(
    _ session: WCSession, activationDidCompleteWith state: WCSessionActivationState,
    error: Error?
  ) {
    update(session)
  }

  nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
    update(session)
  }

  nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}

  /// After the person switches watches, the session has to be activated again
  /// for the new one.
  nonisolated func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }
}

/// The faces to add, each with its preview and Apple's Add Apple Watch Face
/// badge, which Apple asks every face be offered with. Reached from Settings
/// only where there's a watch to add them to.
struct WatchFacesView: View {
  var body: some View {
    List {
      Section {
        ForEach(WatchFace.bundled) { face in
          WatchFaceRow(face: face)
        }
      } footer: {
        Text("Apple's faces, set up with Horizon Time's complications.")
      }
    }
    .navigationTitle("Apple Watch Faces")
    .navigationBarTitleDisplayMode(.inline)
  }
}

private struct WatchFaceRow: View {
  let face: WatchFace

  /// Why the face wasn't added, where the person needs telling.
  @State private var problem: String?

  var body: some View {
    VStack(spacing: 12) {
      if let preview = face.preview {
        Image(uiImage: preview)
          .resizable()
          .scaledToFit()
          .frame(maxHeight: 220)
          .accessibilityLabel("\(face.name), with Horizon Time's complications")
      }
      VStack(spacing: 2) {
        Text(face.name).font(.headline)
        Text(face.watches).font(.subheadline).foregroundStyle(.secondary)
      }
      Button(action: add) {
        Image("AddAppleWatchFace")
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Add \(face.name) to Apple Watch")
      if let problem {
        Text(problem)
          .font(.footnote)
          .foregroundStyle(.secondary)
      }
    }
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity)
    .padding(.vertical, 8)
  }

  /// Asks the system to add the face, which then asks the person, and offers
  /// to install any app whose complications are on it.
  private func add() {
    guard let file = face.file else {
      problem = Self.unreadable
      return
    }
    problem = nil
    // Called back on the main thread, by ClockKit's own account.
    CLKWatchFaceLibrary().addWatchFace(at: file) { error in
      let message = error.flatMap { Self.message(for: $0, name: face.name) }
      Task { @MainActor in problem = message }
    }
  }

  private nonisolated static let unreadable = "This face couldn't be read."

  private nonisolated static func message(for error: Error, name: String) -> String? {
    let error = error as NSError
    guard error.domain == CLKWatchFaceLibrary.ErrorDomain,
      let code = CLKWatchFaceLibrary.ErrorCode(rawValue: error.code)
    else { return error.localizedDescription }
    switch code {
    case .faceNotAvailable:
      return "\(name) isn't on this Apple Watch."
    case .permissionDenied:
      // Taken to be the person turning the face down when asked, which
      // needs nothing said.
      return nil
    case .notFileURL, .invalidFile, .noURL:
      return unreadable
    @unknown default:
      return error.localizedDescription
    }
  }
}
