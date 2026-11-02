import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class HorizonTimeApp extends Application.AppBase {
    hidden var _view as HorizonTimeView or Null = null;

    function initialize() {
        AppBase.initialize();
    }

    // Left unannotated: the expected return type of this override has been
    // spelled differently across SDK versions.
    function getInitialView() {
        var view = new HorizonTimeView();
        _view = view;
        return [view, new HorizonTimeDelegate(view)];
    }

    // The place may have been typed in, or switched off, on the phone.
    function onSettingsChanged() as Void {
        var view = _view;
        if (view != null) {
            view.reloadPlace();
        }
        WatchUi.requestUpdate();
    }
}
