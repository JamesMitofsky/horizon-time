import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// The face: Horizon Time, large, with its label beneath and its flipside
// beneath that in smaller grey type, `7:11 tilrise` under `5:18 pastset`.
// Nothing else, and no clock time.
//
// Laid out from the screen's size and its fonts' heights, so it fits the
// Forerunner 955's 260×260 and the 965's 454×454 alike. Awake, both show
// the same face: white on black, the clearest contrast either screen has.
//
// A Horizon minute ticks over at the crossing's own second, not the clock's,
// but a watch face asleep is only redrawn on the clock's minute. On the
// 955's memory-in-pixel screen, always on, the face also takes the
// once-a-second partial update, which does nothing until a reading's
// `changesAt` has passed and then repaints only the lines that changed.
// Without it, a reading could stand up to 59 seconds after it was due; with
// it, under a second.
//
// The 965's AMOLED screen has no partial updates, and asleep it's either off
// or, with always-on display, guarded against burn-in: no more than a tenth
// of its pixels lit, and none lit for over three minutes. There the face
// shows only the reading, smaller and grey, behind lines that blank every
// other row and swap rows each minute, so no pixel is lit two minutes
// running, and it drifts a little each minute to wear the screen evenly.
// Asleep, that reading can be up to a minute late; awake, the face redraws
// every second.
class HorizonTimeView extends WatchUi.WatchFace {
    const DIGITS_FONT = Graphics.FONT_NUMBER_THAI_HOT;
    const LABEL_FONT = Graphics.FONT_MEDIUM;
    const FLIPSIDE_FONT = Graphics.FONT_SMALL;
    const BACKGROUND = Graphics.COLOR_BLACK;
    const READING_COLOR = Graphics.COLOR_WHITE;
    const FLIPSIDE_COLOR = Graphics.COLOR_LT_GRAY;
    // The reading asleep on a screen that burns in.
    const DIM_DIGITS_FONT = Graphics.FONT_NUMBER_MEDIUM;
    const DIM_LABEL_FONT = Graphics.FONT_SMALL;
    const DIM_COLOR = Graphics.COLOR_LT_GRAY;
    // The dim reading's drift, in pixels either way: one step a minute
    // around this many positions.
    const DRIFT = 12;
    const DRIFT_STEPS = 8;
    // Space between the label and the flipside, in pixels.
    const GAP = 8;
    // How often the place is looked up again while the watch is awake and
    // redrawing every second, in milliseconds. Asleep, it's every minute.
    const PLACE_INTERVAL_MS = 60000l;
    // How far ahead of each full update the clock solves the coming days, so
    // a partial update never has to (see HorizonTime.Clock.warm).
    const WARM_AHEAD_MS = 120000l;

    hidden var _clock as HorizonTime.Clock or Null = null;
    hidden var _placeCheckedAt as Long or Null = null;
    hidden var _reading as HorizonTime.Reading or Null = null;
    hidden var _flipside as HorizonTime.Reading or Null = null;
    hidden var _partialUpdates as Boolean;
    // Whether asleep the screen must be guarded against burn-in, fixed for
    // the device, and whether it's asleep now.
    hidden var _burnIn as Boolean;
    hidden var _asleep as Boolean = false;

    hidden var _width as Number = 0;
    hidden var _readingTop as Number = 0;
    hidden var _readingHeight as Number = 0;
    hidden var _digitsY as Number = 0;
    hidden var _labelY as Number = 0;
    hidden var _flipsideTop as Number = 0;
    hidden var _flipsideHeight as Number = 0;
    hidden var _flipsideY as Number = 0;
    hidden var _dimTop as Number = 0;
    hidden var _dimHeight as Number = 0;
    hidden var _dimDigitsY as Number = 0;
    hidden var _dimLabelY as Number = 0;

    hidden var _noPlace as String;
    hidden var _noPlaceHint as String;
    hidden var _noCrossing as String;
    hidden var _noCrossingHint as String;

    function initialize() {
        WatchFace.initialize();
        _partialUpdates = WatchUi.WatchFace has :onPartialUpdate;
        var settings = System.getDeviceSettings();
        _burnIn = (settings has :requiresBurnInProtection) && settings.requiresBurnInProtection;
        _noPlace = WatchUi.loadResource(Rez.Strings.NoPlace) as String;
        _noPlaceHint = WatchUi.loadResource(Rez.Strings.NoPlaceHint) as String;
        _noCrossing = WatchUi.loadResource(Rez.Strings.NoCrossing) as String;
        _noCrossingHint = WatchUi.loadResource(Rez.Strings.NoCrossingHint) as String;
    }

    // Stacks the three lines and centres the stack. The reading's two lines
    // share one band, and the flipside has its own, so a partial update can
    // repaint either alone.
    function onLayout(dc as Graphics.Dc) as Void {
        _width = dc.getWidth();
        var digits = dc.getFontHeight(DIGITS_FONT);
        var label = dc.getFontHeight(LABEL_FONT);
        var flipside = dc.getFontHeight(FLIPSIDE_FONT);
        var top = (dc.getHeight() - (digits + label + GAP + flipside)) / 2;

        _readingTop = top;
        _readingHeight = digits + label;
        _digitsY = top + digits / 2;
        _labelY = top + digits + label / 2;
        _flipsideTop = top + digits + label + GAP;
        _flipsideHeight = flipside;
        _flipsideY = _flipsideTop + flipside / 2;

        var dimDigits = dc.getFontHeight(DIM_DIGITS_FONT);
        var dimLabel = dc.getFontHeight(DIM_LABEL_FONT);
        _dimHeight = dimDigits + dimLabel;
        _dimTop = (dc.getHeight() - _dimHeight) / 2;
        _dimDigitsY = _dimTop + dimDigits / 2;
        _dimLabelY = _dimTop + dimDigits + dimLabel / 2;
    }

    // Every minute asleep, every second awake.
    function onUpdate(dc as Graphics.Dc) as Void {
        var now = nowMs();
        refreshPlace(now);

        dc.clearClip();
        dc.setColor(BACKGROUND, BACKGROUND);
        dc.clear();

        var clock = _clock;
        if (clock == null) {
            _reading = null;
            _flipside = null;
            if (!(_burnIn && _asleep)) {
                drawMessage(dc, _noPlace, _noPlaceHint);
            }
            return;
        }

        _reading = clock.reading(now);
        _flipside = clock.flipside(now);
        clock.warm(now + WARM_AHEAD_MS);

        var reading = _reading;
        var flipside = _flipside;
        if (_burnIn && _asleep) {
            if (reading != null) {
                drawDim(dc, reading, now);
            }
            return;
        }
        if (reading == null || flipside == null) {
            drawMessage(dc, _noCrossing, _noCrossingHint);
            return;
        }
        drawReading(dc, reading);
        drawFlipside(dc, flipside);
    }

    // Every second asleep, on a power budget the system enforces (see
    // HorizonTimeDelegate). Most calls compare two numbers and return.
    function onPartialUpdate(dc as Graphics.Dc) as Void {
        var clock = _clock;
        if (!_partialUpdates || clock == null) {
            return;
        }
        var now = nowMs();

        var reading = _reading;
        if (reading != null && now >= reading.changesAt) {
            reading = clock.reading(now);
            _reading = reading;
            if (reading != null) {
                dc.setClip(0, _readingTop, _width, _readingHeight);
                clearBand(dc, _readingTop, _readingHeight);
                drawReading(dc, reading);
            }
        }

        var flipside = _flipside;
        if (flipside != null && now >= flipside.changesAt) {
            flipside = clock.flipside(now);
            _flipside = flipside;
            if (flipside != null) {
                dc.setClip(0, _flipsideTop, _width, _flipsideHeight);
                clearBand(dc, _flipsideTop, _flipsideHeight);
                drawFlipside(dc, flipside);
            }
        }

        dc.clearClip();
    }

    function onEnterSleep() as Void {
        _asleep = true;
        WatchUi.requestUpdate();
    }

    function onExitSleep() as Void {
        _asleep = false;
        WatchUi.requestUpdate();
    }

    // The system judged the partial updates too costly. The face then
    // changes on the clock's minute only, up to a minute late.
    function stopPartialUpdates() as Void {
        _partialUpdates = false;
    }

    // Looks the place up again at the next update, after settings change.
    function reloadPlace() as Void {
        _placeCheckedAt = null;
    }

    hidden function refreshPlace(now as Long) as Void {
        var checkedAt = _placeCheckedAt;
        if (checkedAt != null && now - checkedAt < PLACE_INTERVAL_MS) {
            return;
        }
        _placeCheckedAt = now;

        var place = Place.current();
        if (place == null) {
            _clock = null;
            return;
        }
        var clock = _clock;
        // A new clock forgets the days it solved, so it's made only when the
        // place has moved by more than a fix's jitter: 0.0001° is under a
        // tenth of a second of sunrise.
        if (clock == null || Place.moved([clock.latitude, clock.longitude], place, 0.0001d)) {
            _clock = new HorizonTime.Clock(place[0], place[1]);
        }
    }

    hidden function drawReading(dc as Graphics.Dc, reading as HorizonTime.Reading) as Void {
        var center = _width / 2;
        dc.setColor(READING_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(center, _digitsY, DIGITS_FONT, reading.display, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.drawText(center, _labelY, LABEL_FONT, reading.label, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    hidden function drawFlipside(dc as Graphics.Dc, flipside as HorizonTime.Reading) as Void {
        dc.setColor(FLIPSIDE_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_width / 2, _flipsideY, FLIPSIDE_FONT, flipside.display + " " + flipside.label, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // In place of a reading: what's missing on the label's line, and what to
    // do about it on the flipside's.
    hidden function drawMessage(dc as Graphics.Dc, message as String, hint as String) as Void {
        dc.setColor(READING_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_width / 2, _labelY, LABEL_FONT, message, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(FLIPSIDE_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_width / 2, _flipsideY, FLIPSIDE_FONT, hint, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // The reading alone, grey, nudged around a small circle and striped: a
    // black line over every other row, the odd rows one minute and the even
    // the next, so a pixel lit this minute is dark the next.
    hidden function drawDim(dc as Graphics.Dc, reading as HorizonTime.Reading, now as Long) as Void {
        var minute = (now / HorizonTime.MINUTE_MS).toNumber();
        var step = minute % DRIFT_STEPS;
        var angle = Math.PI * 2 * step / DRIFT_STEPS;
        var dx = (DRIFT * Math.cos(angle)).toNumber();
        var dy = (DRIFT * Math.sin(angle)).toNumber();
        var x = _width / 2 + dx;

        dc.setColor(DIM_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, _dimDigitsY + dy, DIM_DIGITS_FONT, reading.display, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.drawText(x, _dimLabelY + dy, DIM_LABEL_FONT, reading.label, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        dc.setColor(BACKGROUND, BACKGROUND);
        var top = _dimTop - DRIFT;
        var bottom = _dimTop + _dimHeight + DRIFT;
        var y = top + ((top + minute) % 2);
        while (y < bottom) {
            dc.drawLine(0, y, _width, y);
            y += 2;
        }
    }

    hidden function clearBand(dc as Graphics.Dc, top as Number, height as Number) as Void {
        dc.setColor(BACKGROUND, BACKGROUND);
        dc.fillRectangle(0, top, _width, height);
    }

    // Unix milliseconds, to the second the watch's clock gives. A reading
    // taken on a whole second is exact for that second, and Time.now() never
    // runs ahead, so a value is never shown early.
    hidden function nowMs() as Long {
        return Time.now().value().toLong() * 1000l;
    }
}
