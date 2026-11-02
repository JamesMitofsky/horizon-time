import Toybox.Lang;
import Toybox.WatchUi;

// Hears from the system when the face's once-a-second partial updates have
// cost more, on average, than the watch allows them. The system stops
// calling them then anyway; this tells the view, so it stops expecting them.
class HorizonTimeDelegate extends WatchUi.WatchFaceDelegate {
    hidden var _view as HorizonTimeView;

    function initialize(view as HorizonTimeView) {
        WatchFaceDelegate.initialize();
        _view = view;
    }

    function onPowerBudgetExceeded(powerInfo as WatchUi.WatchFacePowerInfo) as Void {
        _view.stopPartialUpdates();
    }
}
