import Toybox.Lang;
import Toybox.Math;

// The sky behind a moment, ported from apps/web/src/lib/sky.ts, which is the
// specification: read it for the reasoning behind each value. It keeps that
// file's structure and names, as the Swift port (apps/ios/HorizonTimeKit's
// Sky.swift) does, so the three can be compared side by side, and
// fixtures/sky.json holds the TypeScript's own answers to test it against.
//
// The colour follows the sun's elevation rather than the clock: blue by
// day, warm either side of a crossing, rose and then lavender through
// twilight, deep at night. It's painted as a glow round the sun's place on
// the screen, the sky's dome squashed to fit: east on the left, west on the
// right, the zenith at the top and the horizon along the bottom.
//
// This file is also run under Node against fixtures/sky.json by
// scripts/check-port.mjs, so it keeps to the same subset of Monkey C as
// SunCalc.mc and HorizonTime.mc: see AGENTS.md before reaching outside it.
// Its few departures from the TypeScript, and what the check allows them,
// are noted where they are.
module Sky {
    // [elevation, OKLCH lightness, chroma, hue, clouds, stars], ordered by
    // the sun's elevation in degrees. Blended in OKLab between keyframes,
    // held beyond either end.
    const KEYFRAMES = [
        [-18.0d, 0.11d, 0.03d, 265.0d, 0.12d, 1.0d],
        [-12.0d, 0.16d, 0.04d, 282.0d, 0.18d, 0.7d],
        [-7.0d, 0.32d, 0.055d, 305.0d, 0.3d, 0.15d],
        [-4.0d, 0.57d, 0.07d, 10.0d, 0.55d, 0.0d],
        [-1.0d, 0.86d, 0.055d, 40.0d, 0.85d, 0.0d],
        [4.0d, 0.93d, 0.045d, 75.0d, 0.95d, 0.0d],
        [12.0d, 0.915d, 0.045d, 228.0d, 1.0d, 0.0d]
    ];

    // The relative luminance at which black text and white text read at the
    // same contrast, Math.sqrt(0.05 * 1.05) - 0.05 as JavaScript works it
    // out: paler than this, dark text reads better.
    const SCHEME_TURN = 0.17912878474779204d;

    // How many colours the glow is sampled at.
    const GLOW_STOPS = 17;
    // How far, in degrees of elevation, the glow moves the sun.
    const GLOW_SPREAD = 4.0d;
    // How sharply the glow turns from the sun's colour to the far corner's.
    const GLOW_SHARPNESS = 1.5d;
    // JavaScript's Math.E, to the bit: Toybox's is a 32-bit Float.
    const E = 2.718281828459045d;

    // Where the face's reading sits, as fractions of the screen's width and
    // height: the scheme is read from the sky behind it.
    const FOCUS_X = 0.5d;
    const FOCUS_Y = 0.5d;

    // Stars run from blue-white to pale gold.
    const STAR_TINTS = [0xfffaf0, 0xeef3ff, 0xfff1dc];
    // The site's seeded generator's seed, so every sky shows the same stars.
    const STAR_SEED = 0x5ca77el;
    // Unsigned 32-bit arithmetic, which the generator is written in, in Longs.
    const MASK = 0xffffffffl;

    // Where a cloud's drift starts and ends, as a percentage of the screen's
    // width: wholly off its left edge, then wholly off its right.
    const DRIFT_FROM = -45.0d;
    const DRIFT_TO = 145.0d;
    // A cloud takes this many seconds over its crossing, divided by its
    // width: larger clouds read as nearer, so drift faster.
    const DRIFT_SCALE = 10800.0d;

    // The sky at one moment: `Sky` in the specification.
    class Scene {
        // Light while the sky behind the reading is pale enough for dark
        // text, dark after.
        var isLight as Boolean;
        // The sky's colour behind the reading, 0xRRGGBB.
        var color as Number;
        // The sky across the whole screen: GLOW_STOPS colours, 0xRRGGBB, from
        // the sun's place out to the screen's farthest corner, evenly spaced.
        var glow as Array<Number>;
        // The sun's place on the screen, as fractions of its width and
        // height, with y past 1 for a sun below the horizon, and the glow's
        // reach, the distance from there to the farthest corner.
        var glowX as Double;
        var glowY as Double;
        var glowReach as Double;
        // How much of each cloud's own opacity shows, 0–1.
        var clouds as Double;
        // How much of each star's own brightness shows, 0–1.
        var stars as Double;

        function initialize(isLight as Boolean, color as Number, glow as Array<Number>, glowX as Double, glowY as Double, glowReach as Double, clouds as Double, stars as Double) {
            self.isLight = isLight;
            self.color = color;
            self.glow = glow;
            self.glowX = glowX;
            self.glowY = glowY;
            self.glowReach = glowReach;
            self.clouds = clouds;
            self.stars = stars;
        }
    }

    // The sky over a place at `atMs`, its scheme read from the colour
    // behind (focusX, focusY): `skyAt`.
    function at(atMs as Long, latitude as Double, longitude as Double, focusX as Double, focusY as Double) as Scene {
        var sun = SunCalc.position(atMs, latitude, longitude);
        var altitude = sun[0];
        var azimuth = sun[1];

        // The sun's place on the screen, east on the left, its easting
        // flattened by its height.
        var x = (1.0d - Math.sin(azimuth * SunCalc.RAD) * Math.cos(altitude * SunCalc.RAD)) / 2.0d;
        var y = 1.0d - altitude / 90.0d;
        var reach = hypot(larger(x, 1.0d - x), larger(y, 1.0d - y));

        // Each keyframe's colour in OKLab, and the glow's sharpness through
        // tanh, the same for every sample, so worked out once for all of them.
        var labs = keyframeLabs();
        var edge = tanh(GLOW_SHARPNESS);
        var tint = tintAt(seen(altitude, hypot(focusX - x, focusY - y) / reach, edge), labs);
        var rgb = linearSrgb(tint);
        var glow = new [GLOW_STOPS] as Array<Number>;
        for (var i = 0; i < GLOW_STOPS; i++) {
            glow[i] = hexColor(linearSrgb(tintAt(seen(altitude, i.toDouble() / (GLOW_STOPS - 1).toDouble(), edge), labs)));
        }
        return new Scene(luminance(rgb) >= SCHEME_TURN, hexColor(rgb), glow, x, y, reach, tint[3], tint[4]);
    }

    // The elevation the sky is painted as `distance` out from the sun, 0 at
    // its place and 1 at the screen's farthest corner: raised near the sun
    // and lowered far from it, by GLOW_SPREAD at most. `edge` is
    // tanh(GLOW_SHARPNESS).
    function seen(altitude as Double, distance as Double, edge as Double) as Double {
        return altitude + GLOW_SPREAD * (tanh(GLOW_SHARPNESS * Math.cos(SunCalc.PI * distance)) / edge);
    }

    // Each keyframe's colour in OKLab, in KEYFRAMES' order.
    function keyframeLabs() as Array<Array<Double>> {
        var labs = [] as Array<Array<Double>>;
        for (var i = 0; i < KEYFRAMES.size(); i++) {
            var k = KEYFRAMES[i];
            labs.add(oklab(k[1], k[2], k[3]));
        }
        return labs;
    }

    // The colour, in OKLab, cloud cover and starlight the sky has at a
    // solar elevation, as [l, a, b, clouds, stars], from the keyframes'
    // colours in OKLab, `labs` (keyframeLabs).
    function tintAt(elevation as Double, labs as Array<Array<Double>>) as Array<Double> {
        var last = KEYFRAMES.size() - 1;
        var upper = -1;
        for (var i = 0; i <= last; i++) {
            if (KEYFRAMES[i][0] > elevation) {
                upper = i;
                break;
            }
        }
        var fromIndex;
        var toIndex;
        var held = true;
        if (upper == -1) {
            fromIndex = last;
            toIndex = last;
        } else if (upper == 0) {
            fromIndex = 0;
            toIndex = 0;
        } else {
            fromIndex = upper - 1;
            toIndex = upper;
            held = false;
        }
        var from = KEYFRAMES[fromIndex];
        var to = KEYFRAMES[toIndex];
        var t = held ? 0.0d : (elevation - from[0]) / (to[0] - from[0]);
        var a = labs[fromIndex];
        var b = labs[toIndex];
        return [
            lerp(a[0], b[0], t),
            lerp(a[1], b[1], t),
            lerp(a[2], b[2], t),
            lerp(from[4], to[4], t),
            lerp(from[5], to[5], t)
        ];
    }

    function lerp(a as Double, b as Double, t as Double) as Double {
        return a + (b - a) * t;
    }

    function oklab(l as Double, c as Double, h as Double) as Array<Double> {
        return [l, c * Math.cos(h * SunCalc.RAD), c * Math.sin(h * SunCalc.RAD)];
    }

    // OKLab to linear sRGB, by Björn Ottosson's published matrices, each
    // channel clipped to sRGB.
    function linearSrgb(lab as Array<Double>) as Array<Double> {
        var l = lab[0];
        var a = lab[1];
        var b = lab[2];
        var l_ = Math.pow(l + 0.3963377774d * a + 0.2158037573d * b, 3.0d);
        var m_ = Math.pow(l - 0.1055613458d * a - 0.0638541728d * b, 3.0d);
        var s_ = Math.pow(l - 0.0894841775d * a - 1.291485548d * b, 3.0d);
        return [
            clip(4.0767416621d * l_ - 3.3077115913d * m_ + 0.2309699292d * s_),
            clip(-1.2684380046d * l_ + 2.6097574011d * m_ - 0.3413193965d * s_),
            clip(-0.0041960863d * l_ - 0.7034186147d * m_ + 1.707614701d * s_)
        ];
    }

    function clip(v as Double) as Double {
        return v < 0.0d ? 0.0d : v > 1.0d ? 1.0d : v;
    }

    // WCAG relative luminance of a linear sRGB colour.
    function luminance(rgb as Array<Double>) as Double {
        return 0.2126d * rgb[0] + 0.7152d * rgb[1] + 0.0722d * rgb[2];
    }

    // Linear sRGB to 0xRRGGBB: the site's `#rrggbb`, as a Toybox colour.
    function hexColor(rgb as Array<Double>) as Number {
        return (channel(rgb[0]) * 65536) + (channel(rgb[1]) * 256) + channel(rgb[2]);
    }

    function channel(c as Double) as Number {
        var srgb = c <= 0.0031308d ? 12.92d * c : 1.055d * Math.pow(c, 1.0d / 2.4d) - 0.055d;
        return SunCalc.jsRound(srgb * 255.0d).toNumber();
    }

    // Toybox has no tanh or hypot, so both are written out. Each can differ
    // from V8's by an ulp, which can move a glow colour by one step of 255:
    // the check allows that, and nothing more.
    function tanh(x as Double) as Double {
        var e2x = Math.pow(E, 2.0d * x);
        return (e2x - 1.0d) / (e2x + 1.0d);
    }

    function hypot(x as Double, y as Double) as Double {
        return Math.sqrt(x * x + y * y);
    }

    function larger(a as Double, b as Double) as Double {
        return a > b ? a : b;
    }

    // MARK: Stars

    // One star, fixed in the sky.
    class Star {
        // Where its centre sits, as percentages of the sky's width and
        // height.
        var left as Double;
        var top as Double;
        // Its whole extent, in the site's CSS pixels: a dot's diameter, or a
        // sparkle's span from tip to tip.
        var size as Double;
        // A sparkle, with four rays, rather than a dot.
        var sparkle as Boolean;
        // Its opacity at full night; Scene.stars scales it.
        var brightness as Double;
        // 0xRRGGBB.
        var tint as Number;
        // The site's twinkle, its length in seconds and how far into it the
        // star starts. The face doesn't twinkle (see SkyPainter), but these
        // keep the generator's draws in step with the site's.
        var twinkle as Double;
        var phase as Double;

        function initialize(left as Double, top as Double, size as Double, sparkle as Boolean, brightness as Double, tint as Number, twinkle as Double, phase as Double) {
            self.left = left;
            self.top = top;
            self.size = size;
            self.sparkle = sparkle;
            self.brightness = brightness;
            self.tint = tint;
            self.twinkle = twinkle;
            self.phase = phase;
        }
    }

    // The first `count` of the site's stars, which are spread evenly over
    // the sky however many are taken: placed along a Halton sequence, the
    // rest drawn from a seeded generator. The site rounds each value to a
    // hundredth for CSS; these are left whole, and the check allows the
    // half a hundredth between them.
    function stars(count as Number) as Array<Star> {
        var random = new Random(STAR_SEED);
        var all = [] as Array<Star>;
        for (var i = 0; i < count; i++) {
            var x = halton(i + 1, 2);
            var y = halton(i + 1, 3);
            var magnitude = Math.pow(random.next(), 3.0d);
            var sparkle = magnitude > 0.42d;
            // Dimmer toward the horizon, where a star is seen through more air.
            var horizon = 1.0d - 0.55d * Math.pow(y, 2.0d);
            var tint = random.next();
            var twinkle = 3.0d + 4.0d * random.next();
            var phase = random.next();
            all.add(new Star(
                x * 100.0d,
                y * 100.0d,
                sparkle ? 8.0d + 10.0d * magnitude : 1.5d + 2.5d * magnitude,
                sparkle,
                (0.5d + 0.5d * magnitude) * horizon,
                STAR_TINTS[tint < 0.6d ? 0 : tint < 0.85d ? 1 : 2],
                twinkle,
                phase
            ));
        }
        return all;
    }

    // The `index`th term of the Halton sequence in `base`, in [0, 1).
    function halton(index as Number, base as Number) as Double {
        var result = 0.0d;
        var f = 1.0d / base.toDouble();
        var i = index;
        while (i > 0) {
            result += f * (i % base).toDouble();
            f /= base.toDouble();
            i = i / base;
        }
        return result;
    }

    // The site's mulberry32, in unsigned 32-bit arithmetic held in Longs:
    // JavaScript's `| 0`, `>>>` and Math.imul all keep 32 bits, and the bits
    // are the same whether they're read signed or not.
    class Random {
        hidden var _seed as Long;

        function initialize(seed as Long) {
            self._seed = seed;
        }

        function next() as Double {
            self._seed = (self._seed + 0x6d2b79f5l) & Sky.MASK;
            var s = self._seed;
            var t = Sky.imul(s ^ (s >> 15), 1l | s);
            t = ((t + Sky.imul(t ^ (t >> 7), 61l | t)) & Sky.MASK) ^ t;
            return (t ^ (t >> 14)).toDouble() / 4294967296.0d;
        }
    }

    // Math.imul for two unsigned 32-bit values: their product's low 32 bits,
    // in halves so that no step outgrows a Long.
    function imul(a as Long, b as Long) as Long {
        var low = a * (b & 0xffffl);
        var high = ((a * (b >> 16)) & 0xffffl) << 16;
        return (low + high) & MASK;
    }

    // MARK: Clouds

    // One cloud, drifting left to right across the sky forever.
    class Cloud {
        // The site's image, apps/web/src/assets/sky/<image>.webp, whose
        // outline the face draws (CloudShapes.mc).
        var image as String;
        // Distance from the top, as a percentage of the screen's height.
        var top as Double;
        // Width, as a percentage of the screen's width.
        var width as Double;
        // Seconds into its drift the cloud is at the start of a crossing.
        var head as Number;
        // Its opacity in full daylight; Scene.clouds scales it.
        var opacity as Double;
        // Seconds one crossing takes.
        var duration as Number;

        function initialize(image as String, top as Double, width as Double, head as Number, opacity as Double) {
            self.image = image;
            self.top = top;
            self.width = width;
            self.head = head;
            self.opacity = opacity;
            self.duration = SunCalc.jsRound(Sky.DRIFT_SCALE / width).toNumber();
        }

        // Where the cloud's left edge sits `seconds` into its drift, as a
        // percentage of the screen's width. At 0 it's the site's `start`,
        // where a still image of the sky shows it; the face passes the
        // clock's own seconds, so the clouds keep drifting across wakes.
        function left(seconds as Long) as Double {
            var into = (self.head.toLong() + seconds) % self.duration.toLong();
            return Sky.DRIFT_FROM + (Sky.DRIFT_TO - Sky.DRIFT_FROM) * (into.toDouble() / self.duration.toDouble());
        }
    }

    function clouds() as Array<Cloud> {
        return [
            new Cloud("cloud-1", 8.0d, 12.0d, 284, 0.5d),
            new Cloud("cloud-3", 34.0d, 28.0d, 65, 0.5d),
            new Cloud("cloud-1", 55.0d, 9.0d, 790, 0.35d),
            new Cloud("cloud-3", 74.0d, 15.0d, 398, 0.45d)
        ];
    }
}
