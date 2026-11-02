import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// The face: Horizon Time, large, with its label's initials beside it,
// `5:18 PS`, and beneath that the clock's time, 24-hour, in smaller grey
// type. The initials are the iOS app's: PR, TS, PS and TR for pastrise,
// tilset, pastset and tilrise. ReadingLine lays the reading's line out.
// Around the screen's edge, PhaseRing fills in dark as the day runs,
// sunrise to sunset, and light as the night does.
//
// Made for the Forerunner 965's 454×454 AMOLED screen, and laid out from
// the screen's size and its fonts' heights. Its fonts are Nunito, rounded,
// the site's Mulish's sibling, made for that screen by scripts/fonts.mjs.
//
// Awake, it's drawn over the site's sky for the moment and place
// (SkyPainter), and in its ink: black while the sky behind the reading is
// pale enough for dark text, white after, as the site's text turns. The
// clock's time is the same ink thinned, as the site's secondary text is.
// The ring keeps its own black and white. With no place to paint a sky for,
// it's white on black.
//
// Asleep, the screen is either off or, with always-on display, guarded
// against burn-in: no more than a tenth of its pixels lit, and none lit for
// over three minutes. There the face keeps its reading, the clock's time and
// the ring where they sit awake, the reading smaller, all of it grey on
// black, behind lines that blank every other row of the screen and swap rows
// each minute, so no pixel is lit two minutes running. A watch face asleep is
// redrawn only on the clock's minute, while a Horizon minute ticks over at
// the crossing's own second, so asleep the reading can be up to a minute
// late; awake, the face redraws every second.
class HorizonTimeView extends WatchUi.WatchFace {
    const BACKGROUND = Graphics.COLOR_BLACK;
    // The site's ink: its alpha for text, and for secondary text under a
    // light sky and a dark one (apps/web/src/styles/global.css).
    const INK_ALPHA = 0.96;
    const MUTED_LIGHT_ALPHA = 0.55;
    const MUTED_DARK_ALPHA = 0.62;
    // The reading asleep on a screen that burns in. The clock's time beneath
    // it is this grey thinned as the ink is over a dark sky.
    const DIM_COLOR = Graphics.COLOR_LT_GRAY;
    // Space between the reading and the clock's time, in pixels.
    const GAP = 8;
    // How often the place is looked up again while the watch is awake and
    // redrawing every second, in milliseconds. Asleep, it's every minute.
    const PLACE_INTERVAL_MS = 60000l;

    hidden var _clock as HorizonTime.Clock or Null = null;
    hidden var _placeCheckedAt as Long or Null = null;
    hidden var _asleep as Boolean = false;

    hidden var _sky as SkyPainter;
    // The sky, worked out once a minute, and the clock and minute it was
    // worked out for.
    hidden var _scene as Sky.Scene or Null = null;
    hidden var _sceneClock as HorizonTime.Clock or Null = null;
    hidden var _sceneMinute as Long = -1l;
    // The awake face's ink for this redraw: the reading's colour and the
    // clock's time's.
    hidden var _readingColor as Number = Graphics.COLOR_WHITE;
    hidden var _timeColor as Number = Graphics.COLOR_LT_GRAY;
    // The clock's time's colour asleep.
    hidden var _dimTimeColor as Number;

    // The reading's initials and a message in its place; the clock's time,
    // a message's hint, and the reading's initials asleep.
    hidden var _labelFont as Graphics.FontType;
    hidden var _timeFont as Graphics.FontType;

    hidden var _width as Number = 0;
    hidden var _line as ReadingLine;
    hidden var _dimLine as ReadingLine;
    hidden var _ring as PhaseRing;
    hidden var _timeY as Number = 0;

    hidden var _noPlace as String;
    hidden var _noPlaceHint as String;
    hidden var _noCrossing as String;
    hidden var _noCrossingHint as String;

    function initialize() {
        WatchFace.initialize();
        _labelFont = WatchUi.loadResource(Rez.Fonts.ReadingLabel) as WatchUi.FontResource;
        _timeFont = WatchUi.loadResource(Rez.Fonts.Time) as WatchUi.FontResource;
        _line = new ReadingLine(WatchUi.loadResource(Rez.Fonts.ReadingDigits) as WatchUi.FontResource, _labelFont);
        _dimLine = new ReadingLine(WatchUi.loadResource(Rez.Fonts.DimDigits) as WatchUi.FontResource, _timeFont);
        _ring = new PhaseRing();
        _sky = new SkyPainter();
        _dimTimeColor = Paint.mix(BACKGROUND, DIM_COLOR, MUTED_DARK_ALPHA / INK_ALPHA);
        _noPlace = WatchUi.loadResource(Rez.Strings.NoPlace) as String;
        _noPlaceHint = WatchUi.loadResource(Rez.Strings.NoPlaceHint) as String;
        _noCrossing = WatchUi.loadResource(Rez.Strings.NoCrossing) as String;
        _noCrossingHint = WatchUi.loadResource(Rez.Strings.NoCrossingHint) as String;
    }

    // Stacks the reading over the clock's time, inside the ring, and centres
    // the stack. Asleep, the dim reading is centred where the awake one is,
    // so it stays put as the screen turns off and on.
    function onLayout(dc as Graphics.Dc) as Void {
        _width = dc.getWidth();
        _ring.layout(dc);
        _sky.layout(dc);
        var time = dc.getFontHeight(_timeFont);
        // The reading's middle, with the clock's time beneath it: half the
        // time and its gap above the screen's.
        var middle = (dc.getHeight() - (GAP + time)) / 2;
        _line.place(dc, middle);
        _timeY = _line.top + _line.height + GAP + time / 2;
        _dimLine.place(dc, middle);
    }

    // Every minute asleep, every second awake.
    function onUpdate(dc as Graphics.Dc) as Void {
        var now = nowMs();
        refreshPlace(now);

        dc.clearClip();
        Paint.use(dc, BACKGROUND, 1.0);
        dc.setColor(BACKGROUND, BACKGROUND);
        dc.clear();

        var clock = _clock;
        if (_asleep) {
            if (clock != null) {
                drawAsleep(dc, clock, now);
            }
            return;
        }

        var scene = clock != null ? sceneAt(clock, now) : null;
        if (scene != null) {
            _sky.draw(dc, scene, now / 1000l);
        }
        chooseInk(scene);

        if (clock == null) {
            drawMessage(dc, _noPlace, _noPlaceHint);
            return;
        }
        var reading = clock.reading(now);
        if (reading == null) {
            drawMessage(dc, _noCrossing, _noCrossingHint);
            return;
        }
        drawReading(dc, reading);
        drawTime(dc, _timeColor);
        // A reading means the sun brackets now, so this does too.
        var ends = clock.bracket(now);
        if (ends != null) {
            _ring.draw(dc, ends[0], ends[1], now, false);
        }
    }

    function onEnterSleep() as Void {
        _asleep = true;
        WatchUi.requestUpdate();
    }

    function onExitSleep() as Void {
        _asleep = false;
        WatchUi.requestUpdate();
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

    // The sky at `now`, worked out again when the minute or the place has
    // changed. It moves no faster than the sun does, and SkyPainter repaints
    // its glow only when it's handed a new one.
    hidden function sceneAt(clock as HorizonTime.Clock, now as Long) as Sky.Scene {
        var minute = now / HorizonTime.MINUTE_MS;
        var scene = _scene;
        if (scene == null || minute != _sceneMinute || clock != _sceneClock) {
            scene = Sky.at(now, clock.latitude, clock.longitude, Sky.FOCUS_X, Sky.FOCUS_Y);
            _scene = scene;
            _sceneClock = clock;
            _sceneMinute = minute;
        }
        return scene;
    }

    // The ink for `scene`, or for black with no sky: black or white by the
    // sky's scheme, and each colour that ink at its alpha over the sky
    // behind the reading, as the site's see-through text composites.
    hidden function chooseInk(scene as Sky.Scene or Null) as Void {
        var ground = BACKGROUND;
        var isLight = false;
        if (scene != null) {
            ground = scene.color;
            isLight = scene.isLight;
        }
        var ink = isLight ? Graphics.COLOR_BLACK : Graphics.COLOR_WHITE;
        _readingColor = Paint.mix(ground, ink, INK_ALPHA);
        _timeColor = Paint.mix(ground, ink, isLight ? MUTED_LIGHT_ALPHA : MUTED_DARK_ALPHA);
    }

    hidden function drawReading(dc as Graphics.Dc, reading as HorizonTime.Reading) as Void {
        Paint.use(dc, _readingColor, 1.0);
        _line.draw(dc, _width / 2, reading);
    }

    // The clock's time, 24-hour whatever the watch is set to: `07:05`, `19:42`.
    hidden function drawTime(dc as Graphics.Dc, color as Number) as Void {
        var time = System.getClockTime();
        var text = time.hour.format("%02d") + ":" + time.min.format("%02d");
        Paint.use(dc, color, 1.0);
        dc.drawText(_width / 2, _timeY, _timeFont, text, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // In place of a reading: what's missing on the reading's line, and what
    // to do about it on the clock's time's.
    hidden function drawMessage(dc as Graphics.Dc, message as String, hint as String) as Void {
        Paint.use(dc, _readingColor, 1.0);
        dc.drawText(_width / 2, _line.middle(), _labelFont, message, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        Paint.use(dc, _timeColor, 1.0);
        dc.drawText(_width / 2, _timeY, _timeFont, hint, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // The face asleep: the reading, the clock's time and the ring, grey, and
    // striped over the whole screen by a black line on every other row, the
    // odd rows one minute and the even the next, so a pixel lit this minute
    // is dark the next. With no reading, nothing is lit.
    hidden function drawAsleep(dc as Graphics.Dc, clock as HorizonTime.Clock, now as Long) as Void {
        var reading = clock.reading(now);
        if (reading == null) {
            return;
        }
        Paint.use(dc, DIM_COLOR, 1.0);
        _dimLine.draw(dc, _width / 2, reading);
        drawTime(dc, _dimTimeColor);
        var ends = clock.bracket(now);
        if (ends != null) {
            _ring.draw(dc, ends[0], ends[1], now, true);
        }

        var minute = (now / HorizonTime.MINUTE_MS).toNumber();
        var height = dc.getHeight();
        Paint.use(dc, BACKGROUND, 1.0);
        for (var y = minute % 2; y < height; y += 2) {
            dc.drawLine(0, y, _width, y);
        }
    }

    // Unix milliseconds, to the second the watch's clock gives. A reading
    // taken on a whole second is exact for that second, and Time.now() never
    // runs ahead, so a value is never shown early.
    hidden function nowMs() as Long {
        return Time.now().value().toLong() * 1000l;
    }
}
