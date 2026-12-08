import HorizonTimeKit
import SwiftUI
import UIKit

/// Wheels for a Horizon Time reading: hours, minutes, and which crossing
/// they're counted from or to. The counts stop at the middle of the day or
/// night the label runs in. A `UIPickerView`, since wheel pickers set side by
/// side in SwiftUI take each other's touches.
struct HorizonReadingWheel: UIViewRepresentable {
  @Binding var moment: HorizonMoment
  let coordinates: HorizonCoordinates

  private enum Component: Int, CaseIterable {
    case hours, minutes, label
  }

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeUIView(context: Context) -> UIPickerView {
    let picker = UIPickerView()
    picker.dataSource = context.coordinator
    picker.delegate = context.coordinator
    // Takes the width it's offered, not its own.
    picker.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    return picker
  }

  func updateUIView(_ picker: UIPickerView, context: Context) {
    context.coordinator.wheel = self
    context.coordinator.show(moment, on: picker, animated: false)
  }

  @MainActor
  final class Coordinator: NSObject, UIPickerViewDataSource, UIPickerViewDelegate,
    UIPickerViewAccessibilityDelegate
  {
    var wheel: HorizonReadingWheel
    private var shown: HorizonMoment

    init(_ wheel: HorizonReadingWheel) {
      self.wheel = wheel
      shown = wheel.moment
    }

    func show(_ moment: HorizonMoment, on picker: UIPickerView, animated: Bool) {
      shown = moment
      picker.reloadAllComponents()
      picker.selectRow(moment.minutes / 60, inComponent: Component.hours.rawValue, animated: animated)
      picker.selectRow(moment.minutes % 60, inComponent: Component.minutes.rawValue, animated: animated)
      if let label = HorizonMoment.pageOrder.firstIndex(of: moment.label) {
        picker.selectRow(label, inComponent: Component.label.rawValue, animated: animated)
      }
    }

    func numberOfComponents(in pickerView: UIPickerView) -> Int { Component.allCases.count }

    func pickerView(_ pickerView: UIPickerView, numberOfRowsInComponent component: Int) -> Int {
      switch Component(rawValue: component) {
      case .hours:
        let most = HorizonMoment.greatestMinutes(shown.label, on: shown.date, wheel.coordinates)
        return (most ?? 0) / 60 + 1
      case .minutes: return 60
      case .label: return HorizonMoment.pageOrder.count
      case nil: return 0
      }
    }

    func pickerView(_ pickerView: UIPickerView, titleForRow row: Int, forComponent component: Int)
      -> String?
    {
      switch Component(rawValue: component) {
      case .hours: "\(row) h"
      case .minutes: "\(row < 10 ? "0" : "")\(row) m"
      case .label: HorizonMoment.pageOrder[row].rawValue
      case nil: nil
      }
    }

    func pickerView(_ pickerView: UIPickerView, widthForComponent component: Int) -> CGFloat {
      let share: CGFloat = Component(rawValue: component) == .label ? 0.46 : 0.24
      return pickerView.bounds.width * share
    }

    func pickerView(_ pickerView: UIPickerView, didSelectRow row: Int, inComponent component: Int) {
      let hours = pickerView.selectedRow(inComponent: Component.hours.rawValue)
      let minutes = pickerView.selectedRow(inComponent: Component.minutes.rawValue)
      let label = pickerView.selectedRow(inComponent: Component.label.rawValue)
      let moment = HorizonMoment(
        date: shown.date, label: HorizonMoment.pageOrder[label], minutes: hours * 60 + minutes
      ).clamped(wheel.coordinates)
      // Rolls back from a count the day doesn't reach.
      show(moment, on: pickerView, animated: true)
      wheel.moment = moment
    }

    func pickerView(_ pickerView: UIPickerView, accessibilityLabelForComponent component: Int)
      -> String?
    {
      switch Component(rawValue: component) {
      case .hours: "Hours"
      case .minutes: "Minutes"
      case .label: "Since or until"
      case nil: nil
      }
    }
  }
}
