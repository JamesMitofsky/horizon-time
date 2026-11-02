import Toybox.Lang;
import Toybox.Test;

// Holds the port to fixtures/horizon-time.json and fixtures/sky.json in
// Garmin's own VM, which is what scripts/check-port.mjs can only emulate:
// its Long and Double, its promotions between them, and its libm. The cases are a sample of the
// fixtures, generated into build/fixtures by scripts/fixture-tests.mjs, since
// all of them would not fit in a watch face's memory; check-port.mjs runs
// every case. This file holds what the generated tests call.
//
// Nothing here is annotated (:test) but the tests themselves: test/ is only
// on the source path in test.jungle, so none of it reaches the watch.

// The watch's libm can differ from V8's by an ulp, which moves a crossing by
// a fraction of a millisecond, and both sides truncate to whole ones. As in
// the Swift port's fixture tests, readings must match exactly, since the
// fixtures are taken half a second clear of every whole second.
const FIXTURE_TOLERANCE_MS = 2l;
const FIXTURE_FAILURES_LOGGED = 10;

function checkSunTimes(logger as Test.Logger, cases as Array<Array>) as Boolean {
    var places = fixturePlaces();
    var failures = 0;
    for (var i = 0; i < cases.size(); i++) {
        var c = cases[i];
        var place = places[c[0] as Number];
        var got = SunCalc.crossings(c[1] as Long, place[0], place[1]);
        if (!fixtureClose(got[0], c[2] as Long or Null) || !fixtureClose(got[1], c[3] as Long or Null)) {
            failures = fixtureFailure(logger, failures, "sun times at " + c[1] + ": got " + got + ", want [" + c[2] + ", " + c[3] + "]");
        }
    }
    logger.debug(cases.size() + " sun times, " + failures + " differ");
    return failures == 0;
}

// Each place's cases on one clock, as a watch asks one clock all day.
function checkReadings(logger as Test.Logger, cases as Array<Array>) as Boolean {
    var places = fixturePlaces();
    var clocks = {} as Dictionary<Number, HorizonTime.Clock>;
    var failures = 0;
    for (var i = 0; i < cases.size(); i++) {
        var c = cases[i];
        var index = c[0] as Number;
        var clock = clocks[index];
        if (clock == null) {
            clock = new HorizonTime.Clock(places[index][0], places[index][1]);
            clocks[index] = clock;
        }
        var at = c[1] as Long;
        var reading = clock.reading(at);
        if (!fixtureReadingMatches(reading, c[2] as Array or Null)) {
            failures = fixtureFailure(logger, failures, "reading at " + at + ": got " + fixtureDescribe(reading) + ", want " + c[2]);
        }
        var flipside = clock.flipside(at);
        if (!fixtureReadingMatches(flipside, c[3] as Array or Null)) {
            failures = fixtureFailure(logger, failures, "flipside at " + at + ": got " + fixtureDescribe(flipside) + ", want " + c[3]);
        }
    }
    logger.debug(cases.size() + " readings with flipsides, " + failures + " differ");
    return failures == 0;
}

// The sky on the watch's own VM and libm, which can differ from V8's by an
// ulp: the sun's place to a billionth of a degree, and each colour channel
// to one step of 255, as scripts/check-port.mjs allows the port's own tanh
// and hypot. The scheme must match.
const SKY_DEGREES_TOLERANCE = 0.000000001d;
const SKY_CHANNEL_STEPS = 1;

// `cases` are [place, at, focusX, focusY, altitude, azimuth, isLight, color,
// first, middle and last glow stops].
function checkSkies(logger as Test.Logger, cases as Array<Array>) as Boolean {
    var places = skyFixturePlaces();
    var failures = 0;
    for (var i = 0; i < cases.size(); i++) {
        var c = cases[i];
        var place = places[c[0] as Number];
        var at = c[1] as Long;
        var sun = SunCalc.position(at, place[0], place[1]);
        var scene = Sky.at(at, place[0], place[1], c[2] as Double, c[3] as Double);
        var ok = skyNear(sun[0], c[4] as Double) && skyNear(sun[1], c[5] as Double)
            && scene.isLight == c[6]
            && skyColorClose(scene.color, c[7] as Number)
            && skyColorClose(scene.glow[0], c[8] as Number)
            && skyColorClose(scene.glow[8], c[9] as Number)
            && skyColorClose(scene.glow[16], c[10] as Number);
        if (!ok) {
            failures = fixtureFailure(logger, failures, "sky at " + at + ": got sun " + sun + ", light " + scene.isLight + ", colour " + scene.color.format("%06x") + ", glow " + scene.glow[0].format("%06x") + " " + scene.glow[8].format("%06x") + " " + scene.glow[16].format("%06x") + "; want " + c);
        }
    }
    logger.debug(cases.size() + " skies, " + failures + " differ");
    return failures == 0;
}

// `cases` are [index, left, top, size, sparkle, tint], the site's values
// rounded to hundredths, in order.
function checkStars(logger as Test.Logger, cases as Array<Array>) as Boolean {
    var stars = Sky.stars((cases[cases.size() - 1][0] as Number) + 1);
    var failures = 0;
    for (var i = 0; i < cases.size(); i++) {
        var c = cases[i];
        var index = c[0] as Number;
        var star = stars[index];
        var ok = starNear(star.left, c[1] as Double) && starNear(star.top, c[2] as Double)
            && starNear(star.size, c[3] as Double)
            && star.sparkle == c[4] && star.tint == c[5];
        if (!ok) {
            failures = fixtureFailure(logger, failures, "star " + index + ": got " + [star.left, star.top, star.size, star.sparkle, star.tint.format("%06x")] + "; want " + c);
        }
    }
    logger.debug(cases.size() + " stars, " + failures + " differ");
    return failures == 0;
}

function skyNear(got as Double, want as Double) as Boolean {
    var difference = got - want;
    return difference <= SKY_DEGREES_TOLERANCE && -difference <= SKY_DEGREES_TOLERANCE;
}

function starNear(got as Double, want as Double) as Boolean {
    var difference = got - want;
    return difference <= 0.005000001d && -difference <= 0.005000001d;
}

function skyColorClose(got as Number, want as Number) as Boolean {
    for (var shift = 0; shift <= 16; shift += 8) {
        var difference = ((got >> shift) & 0xff) - ((want >> shift) & 0xff);
        if (difference > SKY_CHANNEL_STEPS || -difference > SKY_CHANNEL_STEPS) {
            return false;
        }
    }
    return true;
}

// `want` is [label, seconds, display, crossing, changesAt], or null.
function fixtureReadingMatches(got as HorizonTime.Reading or Null, want as Array or Null) as Boolean {
    if (got == null || want == null) {
        return got == null && want == null;
    }
    return got.label.equals(want[0])
        && got.seconds.equals(want[1])
        && got.display.equals(want[2])
        && fixtureClose(got.crossing, want[3] as Long)
        && fixtureClose(got.changesAt, want[4] as Long);
}

function fixtureClose(got as Long or Null, want as Long or Null) as Boolean {
    if (got == null || want == null) {
        return got == null && want == null;
    }
    var difference = got - want;
    return difference <= FIXTURE_TOLERANCE_MS && -difference <= FIXTURE_TOLERANCE_MS;
}

function fixtureDescribe(reading as HorizonTime.Reading or Null) as String {
    if (reading == null) {
        return "null";
    }
    return "[" + reading.label + ", " + reading.seconds + ", " + reading.display + ", " + reading.crossing + ", " + reading.changesAt + "]";
}

function fixtureFailure(logger as Test.Logger, failures as Number, message as String) as Number {
    if (failures < FIXTURE_FAILURES_LOGGED) {
        logger.error(message);
    }
    return failures + 1;
}

// The moment of a crossing reads 0:00 past it, never a countdown to the one
// after: the tie the fixtures, taken half a second clear, never land on.
(:test)
function crossingReadsZeroPast(logger as Test.Logger) as Boolean {
    var place = fixturePlaces()[0];
    var clock = new HorizonTime.Clock(place[0], place[1]);
    var times = SunCalc.crossings(1768478400000l, place[0], place[1]);
    var sunrise = times[0] as Long;
    var sunset = times[1] as Long;
    var atSunrise = clock.reading(sunrise);
    var atSunset = clock.reading(sunset);
    return atSunrise != null && atSunrise.display.equals("0:00") && atSunrise.label.equals("pastrise")
        && atSunset != null && atSunset.display.equals("0:00") && atSunset.label.equals("pastset");
}
