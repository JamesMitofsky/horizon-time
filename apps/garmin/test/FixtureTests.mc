import Toybox.Lang;
import Toybox.Test;

// Holds the port to fixtures/horizon-time.json in Garmin's own VM, which is
// what scripts/check-port.mjs can only emulate: its Long and Double, its
// promotions between them, and its libm. The cases are a sample of the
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
