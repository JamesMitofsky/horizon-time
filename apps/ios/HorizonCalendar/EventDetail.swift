import EventKit
import EventKitUI
import SwiftUI

/// The system's own event view, which edits where the calendar allows:
/// attendees, location, notes and
/// the rest come for free, laid out the way Calendar lays them out. Placed
/// behind the calendar, it shows `event` in a sheet while that's set, and
/// sets it back to nil however the sheet closes.
///
/// UIKit presents the sheet rather than SwiftUI. The event view's Done
/// button only tells a delegate, which has to dismiss it: without one the
/// button does nothing. The coordinator is that delegate, and also hears the
/// swipe that closes the sheet, so both lead back to `event`. And a SwiftUI
/// sheet would put a hosting controller between the sheet and the event
/// view, hiding the event view's scroll view from the sheet entirely.
///
/// Presenting it directly isn't enough on its own for the swipe, though: see
/// `EventSheet`.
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
    private var sheet: EventSheet?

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
      controller.allowsEditing = event.calendar?.allowsContentModifications ?? false
      controller.allowsCalendarPreview = false
      controller.delegate = self
      let sheet = EventSheet(rootViewController: controller)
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

/// The navigation controller the event view is presented in, which tells the
/// sheet which scroll view to follow.
///
/// A sheet closes from a drag that starts in a scroll view only when it knows
/// that scroll view, so it can take the drag over once the content is at its
/// top. It asks the controller it presents for its content scroll view, the
/// one bars observe, and a navigation controller passes the question on to
/// the controller on top. That controller finds one by searching its own
/// views, which fails in the event view's: the sheet then knows of no scroll
/// view, so a drag on the event's details (title, time and all) only bounces
/// them, and the navigation bar is the one place a drag moves the sheet.
/// Setting the scroll view explicitly is the fix Apple documents for a
/// hierarchy the search gets wrong. The event view builds its views itself,
/// so they're searched for here, after each layout and once it's on screen,
/// in case it replaces them.
final class EventSheet: UINavigationController {
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    followContentScrollView()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    followContentScrollView()
  }

  private func followContentScrollView() {
    guard let top = topViewController, top.isViewLoaded,
      let scrollView = Self.contentScrollView(in: top.view),
      top.contentScrollView(for: .top) !== scrollView
    else { return }
    top.setContentScrollView(scrollView, for: .top)
  }

  /// The outermost scroll view that covers the most of `root`: the event's
  /// list of details. The search doesn't look inside a scroll view it finds,
  /// so the list's cells aren't walked, and it skips text views, which are
  /// scroll views too but hold a single field such as the notes.
  static func contentScrollView(in root: UIView) -> UIScrollView? {
    var best: UIScrollView?
    var bestArea: CGFloat = 0
    var queue: [UIView] = [root]
    var index = 0
    while index < queue.count {
      let view = queue[index]
      index += 1
      guard !view.isHidden else { continue }
      if let scrollView = view as? UIScrollView, !(scrollView is UITextView) {
        let area = scrollView.bounds.width * scrollView.bounds.height
        if best == nil || area > bestArea {
          best = scrollView
          bestArea = area
        }
        continue
      }
      queue.append(contentsOf: view.subviews)
    }
    return best
  }
}
