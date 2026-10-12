import EventKit
import EventKitUI
import SwiftUI

/// The system's own event view, read-only: attendees, location, notes and
/// the rest come for free, laid out the way Calendar lays them out. Placed
/// behind the calendar, it shows `event` in a sheet while that's set, and
/// sets it back to nil however the sheet closes.
///
/// UIKit presents the sheet rather than SwiftUI, for two reasons. A SwiftUI
/// sheet wraps the event view in a hosting controller, which doesn't tell the
/// sheet about the event view's scroll view, so a drag down the details only
/// bounces them and the sheet follows a drag on the navigation bar's title
/// alone; presented directly, the sheet tracks that scroll view and closes
/// from a drag anywhere at its top, as Calendar's does. And the event view's
/// Done button only tells a delegate, which has to dismiss it: without one
/// the button does nothing. The coordinator is that delegate, and also hears
/// the swipe that closes the sheet, so both lead back to `event`.
struct EventDetail: UIViewControllerRepresentable {
  @Binding var event: EKEvent?

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIViewController(context: Context) -> UIViewController {
    // Only something to present from: the calendar in front takes every touch.
    let host = UIViewController()
    host.view.isUserInteractionEnabled = false
    return host
  }

  func updateUIViewController(_ host: UIViewController, context: Context) {
    context.coordinator.onClose = { event = nil }
    context.coordinator.show(event, from: host)
  }

  static func dismantleUIViewController(_ host: UIViewController, coordinator: Coordinator) {
    coordinator.show(nil, from: host)
  }

  @MainActor
  final class Coordinator: NSObject, EKEventViewDelegate, UIAdaptivePresentationControllerDelegate {
    /// Clears the binding once the sheet has closed by its own means.
    var onClose: () -> Void = {}
    /// The event last asked for, which the sheet shows or is about to.
    private var target: EKEvent?
    /// The sheet on screen, until it starts to leave.
    private var sheet: UINavigationController?

    /// Brings the sheet in line with `event`: presents it, closes it, or
    /// swaps one event for another once the old sheet has gone.
    func show(_ event: EKEvent?, from host: UIViewController) {
      guard event !== target else { return }
      target = event
      if let sheet {
        self.sheet = nil
        sheet.dismiss(animated: true) { [weak self, weak host] in
          guard let host else { return }
          self?.presentTarget(from: host)
        }
      } else {
        presentTarget(from: host)
      }
    }

    private func presentTarget(from host: UIViewController) {
      guard let event = target, sheet == nil else { return }
      guard host.viewIfLoaded?.window != nil, host.presentedViewController == nil else {
        // Nowhere to present from, so nothing is shown: say so, after this
        // update rather than during it.
        target = nil
        Task { [weak self] in self?.onClose() }
        return
      }
      let controller = EKEventViewController()
      controller.event = event
      controller.allowsEditing = false
      controller.allowsCalendarPreview = false
      controller.delegate = self
      let sheet = UINavigationController(rootViewController: controller)
      sheet.presentationController?.delegate = self
      self.sheet = sheet
      host.present(sheet, animated: true)
    }

    /// Done, and anything else the event view finishes with, such as
    /// answering an invitation.
    func eventViewController(_ controller: EKEventViewController, didCompleteWith action: EKEventViewAction) {
      guard let sheet, controller.navigationController === sheet else { return }
      self.sheet = nil
      target = nil
      sheet.dismiss(animated: true)
      onClose()
    }

    /// Swiped away.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
      guard let sheet, presentationController.presentedViewController === sheet else { return }
      self.sheet = nil
      target = nil
      onClose()
    }
  }
}
