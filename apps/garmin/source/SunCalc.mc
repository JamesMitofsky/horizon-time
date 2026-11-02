import Toybox.Lang;
import Toybox.Math;

// The rise-and-set part of suncalc 2.0.2's `getTimes`, which Horizon Time
// (packages/horizon-time) is built on, ported line for line so the two agree
// to the millisecond. It follows apps/ios/HorizonTimeKit's SunCalc.swift,
// which is the same port, formula for formula.
//
// Every value is a Double, because Monkey C's decimal literals and its
// default decimal type are 32-bit Floats: a Julian day near 2.46 million has
// only a quarter of a day's resolution in a Float, so a single Float in here
// would move a crossing by hours without failing to compile. Literals carry
// the `d` suffix for that reason. The order of operations in each formula is
// kept as the JavaScript writes it, so rounding happens the same way.
//
// This file and HorizonTime.mc are also run under Node against
// fixtures/horizon-time.json by scripts/check-port.mjs, which reads Monkey C
// only in the subset written here: see AGENTS.md before reaching outside it.
module SunCalc {
    const DAY_MS = 86400000.0d;
    // JavaScript's Math.PI and Math.PI / 180, to the bit.
    const PI = 3.141592653589793d;
    const RAD = 0.017453292519943295d;
    const J1970 = 2440588.0d;
    const J2000 = 2451545.0d;
    const J0 = 0.0009d;
    // Horizon Time's CROSSING_ALTITUDE, -50 / 60 degrees: the sun's centre 50′
    // below the horizon, 34′ of refraction plus 16′ of semidiameter. suncalc
    // also adds an observer-height correction, which at height 0 is -0 and
    // changes nothing, so it is left out.
    const SUNRISE_ANGLE = -0.8333333333333334d;

    // suncalc's day number for the instant `atMs` (Unix milliseconds): the
    // UTC solar day `getTimes` anchors that instant to. Every instant with the
    // same day number has the same crossings, which is what lets
    // HorizonTime.Clock solve each day once.
    function dayNumber(atMs as Long, longitude as Double) as Number {
        var lw = RAD * -longitude;
        return jsRound(toDays(atMs) - J0 - lw / (2.0d * PI)).toNumber();
    }

    // Sunrise and sunset, in Unix milliseconds, for the UTC solar day
    // `atMs` falls in: `sunCrossings` in the specification. Either is null
    // where the sun doesn't make that crossing that day.
    function crossings(atMs as Long, latitude as Double, longitude as Double) as Array<Long or Null> {
        return crossingsOnDay(dayNumber(atMs, longitude), latitude, longitude);
    }

    // Sunrise and sunset for suncalc's day number `day`.
    function crossingsOnDay(day as Number, latitude as Double, longitude as Double) as Array<Long or Null> {
        var lw = RAD * -longitude;
        var phi = RAD * latitude;
        var d = day.toDouble();
        var dt = solarTransit(d + J0 + lw / (2.0d * PI), lw);
        var dec = sunCoords(toDaysTT(dt))[1];

        var h0 = SUNRISE_ANGLE * RAD;
        var jrise = getSetJ(h0, dt, -1.0d, lw, phi, dec);
        var jset = getSetJ(h0, dt, 1.0d, lw, phi, dec);
        var sunrise = null as Long or Null;
        var sunset = null as Long or Null;
        if (jrise != null) {
            sunrise = fromJulian(jrise + J2000);
        }
        if (jset != null) {
            sunset = fromJulian(jset + J2000);
        }
        return [sunrise, sunset];
    }

    // suncalc's `getPosition`: where the sun stands over a place at `atMs`,
    // as [altitude, azimuth] in degrees. The altitude is apparent, lifted
    // by refraction, which is the sky's own light; the azimuth runs
    // clockwise from north. The sky (Sky.mc) is painted from both.
    function position(atMs as Long, latitude as Double, longitude as Double) as Array<Double> {
        var lw = RAD * -longitude;
        var phi = RAD * latitude;
        var d = toDays(atMs);
        // The position series run on Terrestrial Time, sidereal time on UT.
        var c = sunCoords(toDaysTT(d));
        var H = siderealTime(d, lw) - c[0];
        var h = altitude(H, phi, c[1]);
        return [(h + astroRefraction(h)) / RAD, azimuth(H, phi, c[1])];
    }

    // Clockwise from north, in degrees: suncalc's `(… / rad + 540) % 360`.
    // Monkey C has no remainder for Doubles, but the sum before it lies in
    // [360, 720], so the remainder is one subtraction of 360, which is exact
    // there, as the JavaScript's is; only the sum's top end, 720, takes two.
    function azimuth(H as Double, phi as Double, dec as Double) as Double {
        var a = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / RAD + 540.0d;
        a -= 360.0d;
        return a >= 360.0d ? a - 360.0d : a;
    }

    // Meeus 16.4, in radians, for an altitude in radians; held at the
    // horizon's value below it, where the formula isn't valid.
    function astroRefraction(h as Double) as Double {
        var above = h < 0.0d ? 0.0d : h;
        return 0.0002967d / Math.tan(above + 0.00312536d / (above + 0.08901179d));
    }

    // JavaScript's `new Date(x)` truncates its argument toward zero to a
    // whole millisecond, and so does Double.toLong().
    function fromJulian(j as Double) as Long {
        return ((j + 0.5d - J1970) * DAY_MS).toLong();
    }

    function toDays(ms as Long) as Double {
        return ms.toDouble() / DAY_MS - 0.5d + J1970 - J2000;
    }

    // ΔT = TT − UT in seconds (Espenak & Meeus polynomial fits).
    function deltaT(d as Double) as Double {
        var y = 2000.0d + d / 365.2425d;
        var t;
        if (y < 1920.0d) {
            t = y - 1900.0d;
            return -2.79d + t * (1.494119d + t * (-0.0598939d + t * (0.0061966d - t * 0.000197d)));
        }
        if (y < 1941.0d) {
            t = y - 1920.0d;
            return 21.20d + t * (0.84493d + t * (-0.076100d + t * 0.0020936d));
        }
        if (y < 1961.0d) {
            t = y - 1950.0d;
            return 29.07d + t * (0.407d + t * (-1.0d / 233.0d + t / 2547.0d));
        }
        if (y < 1986.0d) {
            t = y - 1975.0d;
            return 45.45d + t * (1.067d + t * (-1.0d / 260.0d - t / 718.0d));
        }
        if (y < 2005.0d) {
            t = y - 2000.0d;
            return 63.86d + t * (0.3345d + t * (-0.060374d + t * (0.0017275d + t * (0.000651814d + t * 0.00002373599d))));
        }
        if (y < 2050.0d) {
            t = y - 2000.0d;
            return 62.92d + t * (0.32217d + t * 0.005589d);
        }
        t = (y - 1820.0d) / 100.0d;
        return -20.0d + 32.0d * t * t - 0.5628d * (2150.0d - y);
    }

    function toDaysTT(d as Double) as Double {
        return d + deltaT(d) / 86400.0d;
    }

    function altitude(H as Double, phi as Double, dec as Double) as Double {
        return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    }

    function siderealTime(d as Double, lw as Double) as Double {
        return RAD * (280.46061837d + 360.98564736629d * d) - lw;
    }

    // The sun's apparent right ascension and declination, Meeus ch. 25, as
    // [ra, dec].
    function sunCoords(d as Double) as Array<Double> {
        var t = d / 36525.0d;
        var L0 = RAD * (280.46646d + t * (36000.76983d + t * 0.0003032d));
        var M = RAD * (357.52911d + t * (35999.05029d - t * 0.0001537d));
        var sinM = Math.sin(M);
        var cosM = Math.cos(M);
        var C = RAD * ((1.914602d - t * (0.004817d + t * 0.000014d)) * sinM
            + (0.019993d - 0.000101d * t) * 2.0d * sinM * cosM
            + 0.000289d * sinM * (3.0d - 4.0d * sinM * sinM));
        var Om = RAD * (125.04d - 1934.136d * t);
        var L = L0 + C - RAD * (0.00569d + 0.00478d * Math.sin(Om));
        var e = RAD * (23.439291d - t * (0.0130042d + t * (0.00000016d - t * 0.000000504d)))
            + RAD * 0.00256d * Math.cos(Om);
        return [
            Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)),
            Math.asin(Math.sin(e) * Math.sin(L))
        ];
    }

    // JavaScript's Math.round: the nearest integer, ties toward +∞.
    function jsRound(x as Double) as Double {
        var below = floor(x);
        return x - below >= 0.5d ? below + 1.0d : below;
    }

    // Written out rather than taken from Math.floor, whose result type the
    // API leaves open; toLong() truncates toward zero, so a negative value
    // that isn't whole steps down once more.
    function floor(x as Double) as Double {
        var truncated = x.toLong().toDouble();
        return truncated > x ? truncated - 1.0d : truncated;
    }

    function abs(x as Double) as Double {
        return x < 0.0d ? -x : x;
    }

    // An angle wrapped to (−π, π].
    function wrapPi(a as Double) as Double {
        return a - 2.0d * PI * jsRound(a / (2.0d * PI));
    }

    function solarTransit(start as Double, lw as Double) as Double {
        var dt = start;
        for (var i = 0; i < 3; i++) {
            var H = wrapPi(siderealTime(dt, lw) - sunCoords(toDaysTT(dt))[0]);
            dt -= H / (2.0d * PI);
        }
        return dt;
    }

    // When the sun reaches altitude `h0` on one side of transit (-1 rise, +1
    // set), in days since J2000, or null where it never does that day.
    function getSetJ(h0 as Double, dt as Double, sign as Double, lw as Double, phi as Double, decT as Double) as Double or Null {
        var cosH0 = (Math.sin(h0) - Math.sin(phi) * Math.sin(decT)) / (Math.cos(phi) * Math.cos(decT));
        if (cosH0 < -1.0d || cosH0 > 1.0d) {
            return null;
        }

        var d = dt + sign * Math.acos(cosH0) / (2.0d * PI);
        for (var i = 0; i < 2; i++) {
            var c = sunCoords(toDaysTT(d));
            var H = wrapPi(siderealTime(d, lw) - c[0]);
            var h = altitude(H, phi, c[1]);
            var sinH = Math.cos(phi) * Math.cos(c[1]) * Math.sin(H);
            if (abs(sinH) < 0.000001d) {
                break;
            }
            d += (h - h0) / (2.0d * PI * sinH);
        }
        return d;
    }
}
