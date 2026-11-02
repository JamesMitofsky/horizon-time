import Toybox.Lang;

// Horizon Time (LHST), ported from packages/horizon-time/src/horizon-time.ts,
// which is the specification: read it for the reasoning behind each rule.
// Only the reading and its flipside are ported, since a watch face shows
// nothing else. Names follow the TypeScript so the two can be compared side
// by side, and fixtures/horizon-time.json holds its answers for the tests.
//
// A sun cycle runs sunrise to sunrise, split by sunset into daytime and
// nighttime. A reading counts up from the crossing just passed until the next
// one is closer, then counts down to that one:
// pastrise → tilset → pastset → tilrise.
//
// Instants are Unix milliseconds in Longs. The JavaScript holds them in
// doubles, but every one is a whole number of milliseconds there too, and
// every value here is non-negative where it's divided, so Long division
// floors exactly as Math.floor does.
//
// Members are always reached through `self`, and module members from a class
// through the module's name: scripts/check-port.mjs runs this file under Node
// and relies on both (see AGENTS.md).
module HorizonTime {
    const MINUTE_MS = 60000l;
    const DAY_MS = 86400000l;
    // Days of crossings a Clock keeps: the three a reading spans. They're
    // replaced oldest first, so when time moves into a new day, the day that
    // falls out of the three is the one that goes.
    const CACHED_DAYS = 3;

    // A sunrise or sunset.
    class Crossing {
        var at as Long;
        var isSunrise as Boolean;

        function initialize(at as Long, isSunrise as Boolean) {
            self.at = at;
            self.isSunrise = isSunrise;
        }
    }

    // One reading of Horizon Time: `HorizonTime` in the specification.
    class Reading {
        // pastrise, tilset, pastset or tilrise.
        var label as String;
        // Counting up from the crossing, rather than down to it.
        var isElapsed as Boolean;
        // The crossing the label names, in Unix milliseconds.
        var crossing as Long;
        var isSunrise as Boolean;
        // Whole seconds between now and that crossing. Never negative.
        var seconds as Long;
        // Unsigned clock form, e.g. 4:30. The label says which way it runs.
        var display as String;
        // When `display` (or the label) next changes, in Unix milliseconds:
        // the coming minute tick, or the switch to the other half of the
        // phase, whichever lands first. A Horizon minute is measured from the
        // crossing, not the wall clock, so this is what a repaint waits for.
        var changesAt as Long;

        function initialize(label as String, isElapsed as Boolean, crossing as Long, isSunrise as Boolean, seconds as Long, display as String, changesAt as Long) {
            self.label = label;
            self.isElapsed = isElapsed;
            self.crossing = crossing;
            self.isSunrise = isSunrise;
            self.seconds = seconds;
            self.display = display;
            self.changesAt = changesAt;
        }
    }

    // Horizon Time at one place. Solving a day's crossings is most of the
    // work, so each day is solved once and kept by suncalc's day number,
    // which is all its crossings depend on. That gives the same answers as
    // solving afresh every time, which is what the specification does.
    class Clock {
        var latitude as Double;
        var longitude as Double;
        hidden var _days as Array<Number or Null>;
        hidden var _times as Array<Array<Long or Null> or Null>;
        hidden var _oldest as Number;
        // The last crossingsAround list and the three day numbers it was
        // gathered for. A face asks every second, and the list only changes
        // when one of those days does.
        hidden var _around as Array<Crossing> or Null;
        hidden var _aroundFirst as Number;
        hidden var _aroundMiddle as Number;
        hidden var _aroundLast as Number;
        // The last bracket and the list it was found in. Within one list, a
        // pair holds from its first crossing up to its second.
        hidden var _ends as Array<Crossing> or Null;
        hidden var _endsIn as Array<Crossing> or Null;

        function initialize(latitude as Double, longitude as Double) {
            self.latitude = latitude;
            self.longitude = longitude;
            self._days = new [HorizonTime.CACHED_DAYS];
            self._times = new [HorizonTime.CACHED_DAYS];
            self._oldest = 0;
            self._around = null;
            self._aroundFirst = 0;
            self._aroundMiddle = 0;
            self._aroundLast = 0;
            self._ends = null;
            self._endsIn = null;
        }

        // Horizon Time at `now`, or null where the sun does not cross the
        // horizon often enough to bracket it: `horizonTime`.
        function reading(now as Long) as Reading or Null {
            var ends = self.bracket(now);
            if (ends == null) {
                return null;
            }
            return HorizonTime.readingBetween(now, ends[0], ends[1]);
        }

        // The other half of the pair, counted from or to the farther of the
        // two crossings: `horizonFlipside`. Null wherever `reading` is.
        function flipside(now as Long) as Reading or Null {
            var ends = self.bracket(now);
            if (ends == null) {
                return null;
            }
            return HorizonTime.count(now, ends[0], ends[1], !HorizonTime.isNearerPrevious(now, ends[0], ends[1]));
        }

        // The crossings either side of `now`, as [previous, next]: the last
        // at or before it and the first after, or null where the sun doesn't
        // make both within the window. The same pair is handed back, the
        // same array, for as long as it holds, so a caller can tell when it
        // has moved on; it mustn't be changed.
        function bracket(now as Long) as Array<Crossing> or Null {
            var crossings = self.crossingsAround(now);
            var cached = self._ends;
            if (cached != null && crossings == self._endsIn && cached[0].at <= now && now < cached[1].at) {
                return cached;
            }
            var previous = null as Crossing or Null;
            var next = null as Crossing or Null;
            for (var i = 0; i < crossings.size(); i++) {
                var c = crossings[i];
                if (c.at <= now) {
                    previous = c;
                } else if (next == null) {
                    next = c;
                }
            }
            if (previous == null || next == null) {
                return null;
            }
            var ends = [previous, next];
            self._ends = ends;
            self._endsIn = crossings;
            return ends;
        }

        // Every crossing in the three days around `now`, in order. Three
        // because the pair bracketing a moment can straddle a calendar
        // boundary either way, and a night runs through midnight. Gathered
        // again only when one of the three days changes; it mustn't be
        // changed.
        function crossingsAround(now as Long) as Array<Crossing> {
            var first = SunCalc.dayNumber(now - HorizonTime.DAY_MS, self.longitude);
            var middle = SunCalc.dayNumber(now, self.longitude);
            var last = SunCalc.dayNumber(now + HorizonTime.DAY_MS, self.longitude);
            var cached = self._around;
            if (cached != null && first == self._aroundFirst && middle == self._aroundMiddle && last == self._aroundLast) {
                return cached;
            }
            var days = [first, middle, last];
            var all = [] as Array<Crossing>;
            for (var i = 0; i < 3; i++) {
                var times = self.timesOn(days[i]);
                // Taken into locals, which Monkey C's type checker narrows
                // after a null test, as it doesn't an array's elements.
                var sunrise = times[0];
                var sunset = times[1];
                if (sunrise != null) {
                    HorizonTime.insertInOrder(all, new Crossing(sunrise, true));
                }
                if (sunset != null) {
                    HorizonTime.insertInOrder(all, new Crossing(sunset, false));
                }
            }
            self._around = all;
            self._aroundFirst = first;
            self._aroundMiddle = middle;
            self._aroundLast = last;
            return all;
        }

        // [sunrise, sunset] for suncalc's day number `day`, solved once.
        function timesOn(day as Number) as Array<Long or Null> {
            for (var i = 0; i < HorizonTime.CACHED_DAYS; i++) {
                if (self._days[i] == day) {
                    return self._times[i] as Array<Long or Null>;
                }
            }
            var times = SunCalc.crossingsOnDay(day, self.latitude, self.longitude);
            self._days[self._oldest] = day;
            self._times[self._oldest] = times;
            self._oldest = (self._oldest + 1) % HorizonTime.CACHED_DAYS;
            return times;
        }
    }

    // Horizon Time at `now` between the crossings that bracket it, as
    // Clock.bracket gives them: what Clock.reading answers, for a caller
    // that already holds the pair.
    function readingBetween(now as Long, previous as Crossing, next as Crossing) as Reading {
        return HorizonTime.count(now, previous, next, HorizonTime.isNearerPrevious(now, previous, next));
    }

    // Adds `crossing` to `list`, keeping it sorted by time. Equal times keep
    // the order they came in, as the specification's stable sort does.
    function insertInOrder(list as Array<Crossing>, crossing as Crossing) as Void {
        list.add(crossing);
        var i = list.size() - 1;
        while (i > 0 && list[i - 1].at > crossing.at) {
            list[i] = list[i - 1];
            i--;
        }
        list[i] = crossing;
    }

    // Ties hold on the elapsed half: the switch happens once the next
    // crossing is strictly closer, so the moment of a crossing itself reads
    // as 0:00 past it rather than as a countdown to the one after.
    function isNearerPrevious(now as Long, previous as Crossing, next as Crossing) as Boolean {
        return now - previous.at <= next.at - now;
    }

    // `now` counted up from the previous crossing, or down to the next.
    function count(now as Long, previous as Crossing, next as Crossing, isElapsed as Boolean) as Reading {
        var sincePrevious = now - previous.at;
        var untilNext = next.at - now;

        var crossing = isElapsed ? previous : next;
        var distanceMs = isElapsed ? sincePrevious : untilNext;
        var seconds = distanceMs / 1000l;
        if (seconds < 0l) {
            seconds = 0l;
        }

        // An elapsed count changes on the minute measured from its crossing,
        // a countdown on the minute measured to it. Seconds are floored, so a
        // count up changes as it reaches the next whole minute, and a count
        // down the millisecond after it leaves one.
        var untilMinuteTick = isElapsed
            ? HorizonTime.MINUTE_MS - distanceMs % HorizonTime.MINUTE_MS
            : distanceMs % HorizonTime.MINUTE_MS + 1l;

        // Both halves of the pair change hands at the first whole millisecond
        // past the phase's midpoint (a tie at the midpoint still reads as
        // elapsed), and at the next crossing. Which comes next depends on the
        // half of the phase `now` is in, not on which way this count runs.
        var untilSwitch = sincePrevious <= untilNext
            ? (previous.at + next.at) / 2l + 1l - now
            : untilNext;

        var wait = untilMinuteTick < untilSwitch ? untilMinuteTick : untilSwitch;
        if (wait < 1l) {
            wait = 1l;
        }

        var totalMinutes = seconds / 60l;
        var hours = totalMinutes / 60l;
        var minutes = totalMinutes % 60l;

        return new Reading(
            HorizonTime.labelFor(isElapsed, crossing.isSunrise),
            isElapsed,
            crossing.at,
            crossing.isSunrise,
            seconds,
            hours.format("%d") + ":" + minutes.format("%02d"),
            now + wait
        );
    }

    function labelFor(isElapsed as Boolean, isSunrise as Boolean) as String {
        if (isElapsed) {
            return isSunrise ? "pastrise" : "pastset";
        }
        return isSunrise ? "tilrise" : "tilset";
    }
}
