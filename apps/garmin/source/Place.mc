import Toybox.Application;
import Toybox.Lang;
import Toybox.Position;
import Toybox.Weather;

// Where the watch is, for the sun's crossings. A watch face can't turn the
// GPS on, so it reads what the watch already knows, in this order:
//
// 1. Coordinates typed into the face's settings, when they're switched on.
// 2. The newer of the watch's last GPS fix, from its last outdoor activity,
//    and the place of the weather the phone last synced. A fix can be days
//    old, from before a flight, while the weather follows the phone but
//    reports its station's place rather than the wearer's, a few kilometres
//    off at most: about a second of sunrise.
// 3. The last place either gave, kept in storage, so a watch that has lost
//    both (after a restart, say) still reads where it was.
//
// A degree of longitude moves every crossing by four minutes, which is why
// a stale fix loses to a fresh weather report rather than the other way.
module Place {
    const SAVED_KEY = "place";
    // How far a place must move, in degrees, to be saved again: about 0.4
    // seconds of sunrise, and enough to keep storage from being rewritten by
    // a fix that jitters in its last digits.
    const SAVE_THRESHOLD = 0.001d;

    // [latitude, longitude] in degrees, or null where nothing knows.
    function current() as Array<Double> or Null {
        var manual = manualPlace();
        if (manual != null) {
            return manual;
        }
        var fix = newestFix();
        if (fix != null) {
            save(fix);
            return fix;
        }
        return savedPlace();
    }

    function manualPlace() as Array<Double> or Null {
        if (Application.Properties.getValue("UseManualLocation") != true) {
            return null;
        }
        var latitude = degrees(Application.Properties.getValue("Latitude"));
        var longitude = degrees(Application.Properties.getValue("Longitude"));
        if (latitude == null || longitude == null) {
            return null;
        }
        return valid(latitude, longitude);
    }

    // The newer of the last GPS fix and the weather's place.
    function newestFix() as Array<Double> or Null {
        var best = null as Array<Double> or Null;
        var bestWhen = -1;

        var info = Position.getInfo();
        if (info != null && info.accuracy != Position.QUALITY_NOT_AVAILABLE) {
            var place = fromLocation(info.position);
            var when = info.when;
            if (place != null) {
                best = place;
                bestWhen = when != null ? when.value() : 0;
            }
        }

        if (Toybox has :Weather) {
            var conditions = Weather.getCurrentConditions();
            if (conditions != null) {
                var place = fromLocation(conditions.observationLocationPosition);
                var when = conditions.observationTime;
                var seen = when != null ? when.value() : 0;
                if (place != null && seen > bestWhen) {
                    best = place;
                    bestWhen = seen;
                }
            }
        }
        return best;
    }

    function fromLocation(location as Position.Location or Null) as Array<Double> or Null {
        if (location == null) {
            return null;
        }
        var deg = location.toDegrees();
        return valid(deg[0].toDouble(), deg[1].toDouble());
    }

    function savedPlace() as Array<Double> or Null {
        var saved = Application.Storage.getValue(SAVED_KEY);
        if (!(saved instanceof Array) || saved.size() != 2) {
            return null;
        }
        var latitude = degrees(saved[0]);
        var longitude = degrees(saved[1]);
        if (latitude == null || longitude == null) {
            return null;
        }
        return valid(latitude, longitude);
    }

    function save(place as Array<Double>) as Void {
        var saved = savedPlace();
        if (saved != null && !moved(saved, place, SAVE_THRESHOLD)) {
            return;
        }
        Application.Storage.setValue(SAVED_KEY, place);
    }

    // Whether two places are more than `threshold` degrees apart in either
    // coordinate.
    function moved(a as Array<Double>, b as Array<Double>, threshold as Double) as Boolean {
        var dLat = a[0] - b[0];
        var dLon = a[1] - b[1];
        return dLat > threshold || -dLat > threshold || dLon > threshold || -dLon > threshold;
    }

    // A setting's or storage's number as a Double, whichever type it was
    // kept in.
    function degrees(value) as Double or Null {
        if (value instanceof Lang.Double || value instanceof Lang.Float || value instanceof Lang.Number || value instanceof Lang.Long) {
            return value.toDouble();
        }
        return null;
    }

    // The place, or null for one no watch can be at. The Toybox APIs report
    // a missing position as 180° or as 0°, 0°, which is open sea in the Gulf
    // of Guinea, so both are refused.
    function valid(latitude as Double, longitude as Double) as Array<Double> or Null {
        if (latitude < -90.0d || latitude > 90.0d || longitude < -180.0d || longitude > 180.0d) {
            return null;
        }
        if (latitude == 0.0d && longitude == 0.0d) {
            return null;
        }
        return [latitude, longitude];
    }
}
