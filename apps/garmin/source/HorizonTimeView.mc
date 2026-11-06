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
// Made for round AMOLED screens (scripts/devices.mjs), first the Forerunner
// 965's, 454 pixels across, and laid out from the screen's size and its
// fonts' heights, so it keeps the 965's proportions on each. Its fonts are
// Nunito, rounded, the site's Mulish's sibling, made for each screen's size
// by scripts/fonts.mjs, which checks the widest reading fits on it.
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
    // Space between the reading and the clock's time, in pixels on the 965's
    // screen, REFERENCE_WIDTH across, and scaled to others' widths, as
    // scripts/fonts.mjs scales the fonts and lays them out.
    const GAP = 8;
    const REFERENCE_WIDTH = 454;
    // The place is looked up twice a day, at these hours of the watch's
    // own clock, 4:00 and 16:00, and otherwise only when there's none yet
    // or settings change. It comes from the last GPS fix or the phone's
    // weather, and asking for both, and storage, is the most a redraw can
    // do, while the wearer rarely moves far enough in half a day to move
    // the sun's crossings by much.
    const PLACE_HOURS = [4, 16];
    // Awake, the face draws at once, so a lookup that's due waits for it to
    // sleep, so that waking the screen never waits on one, unless it's this
    // long past due, in milliseconds.
    const PLACE_OVERDUE_MS = 3600000l;

    hidden var _clock as HorizonTime.Clock or Null = null;
    hidden var _placeCheckedAt as Long or Null = null;
    hidden var _asleep as Boolean = false;

    // The reading last shown, the pair of crossings it was counted between
    // and when it was counted: it stands until it changes, at its
    // changesAt, or the pair moves on.
    hidden var _reading as HorizonTime.Reading or Null = null;
    hidden var _readingEnds as Array<HorizonTime.Crossing> or Null = null;
    hidden var _readingFrom as Long = 0l;
    // The clock's time as last drawn, and the minute of the day it's for.
    hidden var _timeText as String = "";
    hidden var _timeMinute as Number = -1;
    // The asleep face's stripes, made once (drawStripes).
    hidden var _stripes as Graphics.BufferedBitmapReference or Null = null;
    // The scene the ink was last chosen for, and whether it has been.
    hidden var _inkScene as Sky.Scene or Null = null;
    hidden var _inkChosen as Boolean = false;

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
    hidden var _gap as Number = 0;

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
        _gap = GAP * _width / REFERENCE_WIDTH;
        _ring.layout(dc);
        _sky.layout(dc);
        var time = dc.getFontHeight(_timeFont);
        // The reading's middle, with the clock's time beneath it: half the
        // time and its gap above the screen's.
        var middle = (dc.getHeight() - (_gap + time)) / 2;
        _line.place(dc, middle);
        _timeY = _line.top + _line.height + _gap + time / 2;
        _dimLine.place(dc, middle);
    }

    // Every minute asleep, every second awake.
    function onUpdate(dc as Graphics.Dc) as Void {
        var now = nowMs();
        refreshPlace(now);

        dc.clearClip();
        Paint.use(dc, BACKGROUND, 1.0);

        var clock = _clock;
        if (_asleep) {
            clearScreen(dc);
            if (clock != null) {
                drawAsleep(dc, clock, now);
            }
            return;
        }

        var scene = clock != null ? sceneAt(clock, now) : null;
        if (scene != null) {
            // The sky covers the whole screen, so it's drawn over nothing.
            _sky.draw(dc, scene, now / 1000l);
        } else {
            clearScreen(dc);
        }
        chooseInk(scene);

        if (clock == null) {
            drawMessage(dc, _noPlace, _noPlaceHint);
            return;
        }
        var ends = clock.bracket(now);
        if (ends == null) {
            drawMessage(dc, _noCrossing, _noCrossingHint);
            return;
        }
        drawReading(dc, readingAt(now, ends));
        drawTime(dc, _timeColor);
        _ring.draw(dc, ends[0], ends[1], now, false);
    }

    hidden function clearScreen(dc as Graphics.Dc) as Void {
        dc.setColor(BACKGROUND, BACKGROUND);
        dc.clear();
    }

    // The reading at `now` between `ends`, from clock.bracket: the last one
    // counted, while it stands, otherwise counted again.
    hidden function readingAt(now as Long, ends as Array<HorizonTime.Crossing>) as HorizonTime.Reading {
        var reading = _reading;
        if (reading != null && ends == _readingEnds && _readingFrom <= now && now < reading.changesAt) {
            return reading;
        }
        reading = HorizonTime.readingBetween(now, ends[0], ends[1]);
        _reading = reading;
        _readingEnds = ends;
        _readingFrom = now;
        return reading;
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

    // Looks the place up when it's due: at once with none yet or after
    // settings change, otherwise once each of PLACE_HOURS has passed since
    // the last lookup, asleep where it can be.
    hidden function refreshPlace(now as Long) as Void {
        var checkedAt = _placeCheckedAt;
        if (checkedAt != null && _clock != null) {
            var due = lastPlaceHour(now);
            // A clock set back past the last lookup makes it due, too.
            var isDue = checkedAt < due || checkedAt > now;
            if (!isDue || (!_asleep && now - due < PLACE_OVERDUE_MS)) {
                return;
            }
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

    // The last of PLACE_HOURS at or before `now`, in Unix milliseconds, by
    // the watch's clock: read from its time of day, so it follows the watch
    // into a new time zone or out of summer time with no offset to work out.
    hidden function lastPlaceHour(now as Long) as Long {
        var time = System.getClockTime();
        var midnight = now - ((time.hour * 3600 + time.min * 60 + time.sec) * 1000).toLong();
        var hours = PLACE_HOURS as Array<Number>;
        for (var i = hours.size() - 1; i >= 0; i--) {
            if (time.hour >= hours[i]) {
                return midnight + hours[i].toLong() * 3600000l;
            }
        }
        // Before the first: the last of yesterday's.
        return midnight + (hours[hours.size() - 1] - 24).toLong() * 3600000l;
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
        if (_inkChosen && scene == _inkScene) {
            return;
        }
        _inkChosen = true;
        _inkScene = scene;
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
        var minute = time.hour * 60 + time.min;
        if (minute != _timeMinute) {
            _timeText = time.hour.format("%02d") + ":" + time.min.format("%02d");
            _timeMinute = minute;
        }
        Paint.use(dc, color, 1.0);
        dc.drawText(_width / 2, _timeY, _timeFont, _timeText, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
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
        var ends = clock.bracket(now);
        if (ends == null) {
            return;
        }
        Paint.use(dc, DIM_COLOR, 1.0);
        _dimLine.draw(dc, _width / 2, readingAt(now, ends));
        drawTime(dc, _dimTimeColor);
        _ring.draw(dc, ends[0], ends[1], now, true);

        var minute = (now / HorizonTime.MINUTE_MS).toNumber();
        drawStripes(dc, minute % 2);
    }

    // A black line on every other row of the screen, from row `first`.
    // They're one draw: a pixel-wide column of the rows, black and clear by
    // turns, stretched across the screen, from its first row or its second.
    // With no memory for that, they're drawn line by line.
    hidden function drawStripes(dc as Graphics.Dc, first as Number) as Void {
        var height = dc.getHeight();
        var stripes = stripesBitmap(height);
        if (stripes != null) {
            var transform = new Graphics.AffineTransform();
            transform.scale(_width.toFloat(), 1.0);
            dc.drawBitmap2(0, 0, stripes, {
                :bitmapY => first,
                :bitmapHeight => height,
                :transform => transform,
                :filterMode => Graphics.FILTER_MODE_POINT
            });
            return;
        }
        Paint.use(dc, BACKGROUND, 1.0);
        for (var y = first; y < height; y += 2) {
            dc.drawLine(0, y, _width, y);
        }
    }

    // The stripes' column: a row over the screen's height, black on its
    // even rows and clear on its odd, made when first wanted and again
    // whenever the system has taken its memory back, or null.
    hidden function stripesBitmap(height as Number) as Graphics.BufferedBitmap or Null {
        var reference = _stripes;
        var bitmap = reference != null ? reference.get() as Graphics.BufferedBitmap or Null : null;
        if (bitmap != null && bitmap.isCached()) {
            return bitmap;
        }
        if (bitmap == null) {
            try {
                reference = Graphics.createBufferedBitmap({
                    :width => 1,
                    :height => height + 1,
                    :alphaBlending => Graphics.ALPHA_BLENDING_FULL
                });
            } catch (error) {
                return null;
            }
            _stripes = reference;
            bitmap = reference.get() as Graphics.BufferedBitmap or Null;
            if (bitmap == null) {
                return null;
            }
        }
        var stripes = bitmap.getDc();
        stripes.setColor(Graphics.COLOR_TRANSPARENT, Graphics.COLOR_TRANSPARENT);
        stripes.clear();
        stripes.setColor(BACKGROUND, BACKGROUND);
        for (var y = 0; y <= height; y += 2) {
            stripes.drawPoint(0, y);
        }
        return bitmap;
    }

    // Unix milliseconds, to the second the watch's clock gives. A reading
    // taken on a whole second is exact for that second, and Time.now() never
    // runs ahead, so a value is never shown early.
    hidden function nowMs() as Long {
        return Time.now().value().toLong() * 1000l;
    }
}
