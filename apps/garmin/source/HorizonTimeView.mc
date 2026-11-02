import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// The face: Horizon Time, large, with its label's initials beside it,
// `5:18 PS`, and beneath that the clock's time, 24-hour, in smaller grey
// type. The initials are the iOS app's: PR, TS, PS and TR for pastrise,
// tilset, pastset and tilrise. ReadingLine lays the reading's line out.
// Around the screen's edge, PhaseRing fills as the day or night under way
// runs, from sunrise to sunset or sunset to sunrise.
//
// Laid out from the screen's size and its fonts' heights, so it fits the
// Forerunner 955's 260×260 and the 965's 454×454 alike. Awake, both show
// the same face: white on black, the clearest contrast either screen has.
//
// A Horizon minute ticks over at the crossing's own second, not the clock's,
// but a watch face asleep is only redrawn on the clock's minute. On the
// 955's memory-in-pixel screen, always on, the face also takes the
// once-a-second partial update, which does nothing until a reading's
// `changesAt` has passed and then repaints only the reading. Without it, a
// reading could stand up to 59 seconds after it was due; with it, under a
// second. The clock's time and the ring change on the clock's minute, when
// the face is redrawn anyway, so a partial update repaints only the reading's
// band, and only within the ring.
//
// The 965's AMOLED screen has no partial updates, and asleep it's either off
// or, with always-on display, guarded against burn-in: no more than a tenth
// of its pixels lit, and none lit for over three minutes. There the face
// leaves out the ring, which can't move off its pixels, and shows only the
// reading, smaller and grey, behind lines that blank every other row and
// swap rows each minute, so no pixel is lit two minutes running, and it
// drifts a little each minute to wear the screen evenly.
// Asleep, that reading can be up to a minute late; awake, the face redraws
// every second.
class HorizonTimeView extends WatchUi.WatchFace {
    // The reading's digits, the largest of these that fits.
    const DIGITS_FONTS = [Graphics.FONT_NUMBER_THAI_HOT, Graphics.FONT_NUMBER_HOT, Graphics.FONT_NUMBER_MEDIUM] as Array<Graphics.FontDefinition>;
    const LABEL_FONT = Graphics.FONT_MEDIUM;
    const TIME_FONT = Graphics.FONT_SMALL;
    const BACKGROUND = Graphics.COLOR_BLACK;
    const READING_COLOR = Graphics.COLOR_WHITE;
    const TIME_COLOR = Graphics.COLOR_LT_GRAY;
    // The reading asleep on a screen that burns in.
    const DIM_DIGITS_FONTS = [Graphics.FONT_NUMBER_MEDIUM, Graphics.FONT_NUMBER_MILD] as Array<Graphics.FontDefinition>;
    const DIM_LABEL_FONT = Graphics.FONT_SMALL;
    const DIM_COLOR = Graphics.COLOR_LT_GRAY;
    // The dim reading's drift, in pixels either way: one step a minute
    // around this many positions.
    const DRIFT = 12;
    const DRIFT_STEPS = 8;
    // Space between the reading and the clock's time, in pixels.
    const GAP = 8;
    // Space kept clear at the reading's ends, in pixels.
    const MARGIN = 16;
    // How often the place is looked up again while the watch is awake and
    // redrawing every second, in milliseconds. Asleep, it's every minute.
    const PLACE_INTERVAL_MS = 60000l;
    // How far ahead of each full update the clock solves the coming days, so
    // a partial update never has to (see HorizonTime.Clock.warm).
    const WARM_AHEAD_MS = 120000l;

    hidden var _clock as HorizonTime.Clock or Null = null;
    hidden var _placeCheckedAt as Long or Null = null;
    hidden var _reading as HorizonTime.Reading or Null = null;
    hidden var _partialUpdates as Boolean;
    // Whether asleep the screen must be guarded against burn-in, fixed for
    // the device, and whether it's asleep now.
    hidden var _burnIn as Boolean;
    hidden var _asleep as Boolean = false;

    hidden var _width as Number = 0;
    hidden var _line as ReadingLine;
    hidden var _dimLine as ReadingLine;
    hidden var _ring as PhaseRing;
    hidden var _timeY as Number = 0;
    // The part of the reading's band inside the ring, which a partial update
    // repaints.
    hidden var _bandLeft as Number = 0;
    hidden var _bandWidth as Number = 0;

    hidden var _noPlace as String;
    hidden var _noPlaceHint as String;
    hidden var _noCrossing as String;
    hidden var _noCrossingHint as String;

    function initialize() {
        WatchFace.initialize();
        _line = new ReadingLine(LABEL_FONT);
        _dimLine = new ReadingLine(DIM_LABEL_FONT);
        _ring = new PhaseRing();
        _partialUpdates = WatchUi.WatchFace has :onPartialUpdate;
        var settings = System.getDeviceSettings();
        _burnIn = (settings has :requiresBurnInProtection) && settings.requiresBurnInProtection;
        _noPlace = WatchUi.loadResource(Rez.Strings.NoPlace) as String;
        _noPlaceHint = WatchUi.loadResource(Rez.Strings.NoPlaceHint) as String;
        _noCrossing = WatchUi.loadResource(Rez.Strings.NoCrossing) as String;
        _noCrossingHint = WatchUi.loadResource(Rez.Strings.NoCrossingHint) as String;
    }

    // Stacks the reading over the clock's time and centres the stack. The
    // reading has its own band, so a partial update can repaint it alone.
    // Both sit inside the ring. Asleep on a screen that burns in, the dim
    // reading is centred alone, without the ring, with room to drift.
    function onLayout(dc as Graphics.Dc) as Void {
        _width = dc.getWidth();
        _ring.layout(dc);
        var time = dc.getFontHeight(TIME_FONT);
        _line.fit(dc, DIGITS_FONTS, GAP + time, MARGIN, _ring.inset);
        _timeY = _line.top + _line.height + GAP + time / 2;
        _bandWidth = _line.room(dc, _ring.inset);
        _bandLeft = (_width - _bandWidth) / 2;
        _dimLine.fit(dc, DIM_DIGITS_FONTS, 0, MARGIN + 2 * DRIFT, 0);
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
            if (!(_burnIn && _asleep)) {
                drawMessage(dc, _noPlace, _noPlaceHint);
            }
            return;
        }

        var reading = clock.reading(now);
        _reading = reading;
        clock.warm(now + WARM_AHEAD_MS);

        if (_burnIn && _asleep) {
            if (reading != null) {
                drawDim(dc, reading, now);
            }
            return;
        }
        if (reading == null) {
            drawMessage(dc, _noCrossing, _noCrossingHint);
            return;
        }
        drawReading(dc, reading);
        drawTime(dc);
        // A reading means the sun brackets now, so this does too.
        var ends = clock.bracket(now);
        if (ends != null) {
            _ring.draw(dc, ends[0], ends[1], now);
        }
    }

    // Every second asleep, on a power budget the system enforces (see
    // HorizonTimeDelegate). Most calls compare two numbers and return.
    // Only the reading can change between full updates; the clock's time
    // and the ring wait for the next, on its minute.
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
                dc.setClip(_bandLeft, _line.top, _bandWidth, _line.height);
                clearBand(dc);
                drawReading(dc, reading);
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
        dc.setColor(READING_COLOR, Graphics.COLOR_TRANSPARENT);
        _line.draw(dc, _width / 2, 0, reading);
    }

    // The clock's time, 24-hour whatever the watch is set to: `07:05`, `19:42`.
    hidden function drawTime(dc as Graphics.Dc) as Void {
        var time = System.getClockTime();
        var text = time.hour.format("%02d") + ":" + time.min.format("%02d");
        dc.setColor(TIME_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_width / 2, _timeY, TIME_FONT, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // In place of a reading: what's missing on the reading's line, and what
    // to do about it on the clock's time's.
    hidden function drawMessage(dc as Graphics.Dc, message as String, hint as String) as Void {
        dc.setColor(READING_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_width / 2, _line.middle(), LABEL_FONT, message, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        dc.setColor(TIME_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawText(_width / 2, _timeY, TIME_FONT, hint, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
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

        dc.setColor(DIM_COLOR, Graphics.COLOR_TRANSPARENT);
        _dimLine.draw(dc, _width / 2 + dx, dy, reading);

        dc.setColor(BACKGROUND, BACKGROUND);
        var top = _dimLine.top - DRIFT;
        var bottom = _dimLine.top + _dimLine.height + DRIFT;
        var y = top + ((top + minute) % 2);
        while (y < bottom) {
            dc.drawLine(0, y, _width, y);
            y += 2;
        }
    }

    // Blanks the reading's band inside the ring, leaving the ring as it was.
    hidden function clearBand(dc as Graphics.Dc) as Void {
        dc.setColor(BACKGROUND, BACKGROUND);
        dc.fillRectangle(_bandLeft, _line.top, _bandWidth, _line.height);
    }

    // Unix milliseconds, to the second the watch's clock gives. A reading
    // taken on a whole second is exact for that second, and Time.now() never
    // runs ahead, so a value is never shown early.
    hidden function nowMs() as Long {
        return Time.now().value().toLong() * 1000l;
    }
}
