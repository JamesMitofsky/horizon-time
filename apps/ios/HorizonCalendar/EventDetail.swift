import EventKit
import EventKitUI
import SwiftUI

/// The system's own event view, read-only: attendees, location, notes and
/// the rest come for free, laid out the way Calendar lays them out.
struct EventDetail: UIViewControllerRepresentable {
  let event: EKEvent

  func makeUIViewController(context: Context) -> UINavigationController {
    let controller = EKEventViewController()
    controller.event = event
    controller.allowsEditing = false
    controller.allowsCalendarPreview = false
    return UINavigationController(rootViewController: controller)
  }

  func updateUIViewController(_ controller: UINavigationController, context: Context) {}
}
