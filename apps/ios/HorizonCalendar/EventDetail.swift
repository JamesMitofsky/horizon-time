import EventKit
import EventKitUI
import HorizonTimeKit
import SwiftUI

/// The system's own event view: attendees, location, notes and the rest
/// come for free, laid out the way Calendar lays them out. Placed behind the
/// calendar, it shows `event` in a sheet while that's set, and sets it back
/// to nil however the sheet closes.
///
/// Its Edit button is the app's, opening `NewEventSheet` over it, since the
/// system's editor only reads the clock and knows nothing of what an event
/// stays at. The system's editing is turned off, which also takes away the
/// view's own Delete Event: deleting is the sheet's.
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
  /// Where the person is, for editing an event that isn't tethered.
  let coordinates: HorizonCoordinates
  @Environment(CalendarStore.self) private var store

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIViewController(context: Context) -> UIViewController {
    // Only something to present from: the calendar in front takes every touch.
    let host = UIViewController()
    host.view.isUserInteractionEnabled = false
    return host
  }

  func updateUIViewController(_ host: UIViewController, context: Context) {
    context.coordinator.onClose = { event = nil }
    context.coordinator.store = store
    context.coordinator.coordinates = coordinates
    context.coordinator.show(event, from: host)
  }

  static func dismantleUIViewController(_ host: UIViewController, coordinator: Coordinator) {
    coordinator.show(nil, from: host)
  }

  @MainActor
  final class Coordinator: NSObject, EKEventViewDelegate, UIAdaptivePresentationControllerDelegate {
    /// Clears the binding once the sheet has closed by its own means.
    var onClose: () -> Void = {}
    var store: CalendarStore?
    var coordinates = HorizonCoordinates(latitude: 0, longitude: 0)
    /// The event last asked for, which the sheet shows or is about to.
    private var target: EKEvent?
    /// The sheet on screen, until it starts to leave.
    private var sheet: EventSheet?
    /// The editor over the sheet, while it's open.
    private var editor: UIViewController?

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
      let sheet = EventSheet(rootViewController: eventView(for: event))
      sheet.presentationController?.delegate = self
      self.sheet = sheet
      host.present(sheet, animated: true)
    }

    private func eventView(for event: EKEvent) -> EKEventViewController {
      let controller = EditableEventViewController()
      controller.event = event
      controller.allowsEditing = false
      controller.allowsCalendarPreview = false
      controller.delegate = self
      controller.keys = SunTetherKeeper.keys(of: event)
      if event.calendar?.allowsContentModifications ?? false {
        controller.onEdit = { [weak self] in self?.edit(event) }
      }
      return controller
    }

    /// Opens the app's editor for `event` over its details.
    private func edit(_ event: EKEvent) {
      guard let store, let sheet, editor == nil, sheet.presentedViewController == nil else { return }
      let editor = UIHostingController(
        rootView: NewEventSheet(
          editing: event, series: store.series(of: event), tether: store.tether(of: event),
          coordinates: coordinates,
          onFinish: { [weak self] outcome in self?.finishEditing(event, outcome) }
        )
        .environment(store))
      editor.presentationController?.delegate = self
      self.editor = editor
      sheet.present(editor, animated: true)
    }

    private func finishEditing(_ event: EKEvent, _ outcome: NewEventSheet.Outcome) {
      guard let editor else { return }
      self.editor = nil
      switch outcome {
      case .cancelled:
        editor.dismiss(animated: true)
      case .saved:
        // A fresh view of the event, since the old one shows what it was.
        sheet?.setViewControllers([eventView(for: event)], animated: false)
        editor.dismiss(animated: true)
      case .deleted:
        // Nothing left to show: both sheets go together, dismissed from
        // below them, since dismissing the event view's sheet itself would
        // only take away the editor it presents.
        guard let sheet, let presenter = sheet.presentingViewController else {
          return editor.dismiss(animated: true)
        }
        self.sheet = nil
        target = nil
        presenter.dismiss(animated: true)
        onClose()
      }
    }

    /// Done, and anything else the event view finishes with, such as
    /// answering an invitation, or its own Delete Event, which the system
    /// keeps even with its editing off.
    func eventViewController(_ controller: EKEventViewController, didCompleteWith action: EKEventViewAction) {
      guard let sheet, controller.navigationController === sheet else { return }
      if action == .deleted, let keys = (controller as? EditableEventViewController)?.keys {
        store?.deleted(keys)
      }
      self.sheet = nil
      target = nil
      sheet.dismiss(animated: true)
      onClose()
    }

    /// Swiped away: the editor, which a swipe closes only while nothing has
    /// been changed, or the event view.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
      if let editor, presentationController.presentedViewController === editor {
        self.editor = nil
        return
      }
      guard let sheet, presentationController.presentedViewController === sheet else { return }
      self.sheet = nil
      target = nil
      onClose()
    }
  }
}

/// The system's event view with the app's Edit button, put back each time it
/// appears, since the view sets its own bar items as it lays out.
///
/// From iOS 27 the view has its own Delete Event in its list, and still sets
/// the one in its toolbar it has always had, so in a navigation controller
/// both show. The toolbar is hidden there, leaving the one in the list;
/// before, the toolbar's is the only one, and stays.
final class EditableEventViewController: EKEventViewController {
  /// Opens the editor; nil where the event's calendar can't be changed.
  var onEdit: (() -> Void)?
  /// The event's identifiers, taken before it can be deleted, to end its
  /// tether if it is.
  var keys: Set<String> = []

  private lazy var editButton = UIBarButtonItem(
    systemItem: .edit, primaryAction: UIAction { [weak self] _ in self?.onEdit?() })

  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    placeEditButton()
    hideDuplicateDelete()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    placeEditButton()
    hideDuplicateDelete()
  }

  private func hideDuplicateDelete() {
    guard #available(iOS 27, *), let navigationController, !navigationController.isToolbarHidden
    else { return }
    navigationController.setToolbarHidden(true, animated: false)
  }

  private func placeEditButton() {
    guard onEdit != nil else { return }
    var items = navigationItem.rightBarButtonItems ?? []
    guard !items.contains(editButton) else { return }
    items.append(editButton)
    navigationItem.rightBarButtonItems = items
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
