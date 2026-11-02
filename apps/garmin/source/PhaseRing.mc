import Toybox.Graphics;
import Toybox.Lang;

// A ring around the screen's edge that fills in clockwise from six o'clock
// as the phase under way runs: dark by day, sunrise to sunset, against the
// pale sky, and light by night, sunset to sunrise, against the dark one.
// What the phase has yet to run isn't drawn, so the sky shows through it.
// Each crossing empties the ring and the next phase starts it again in its
// own tone. Halfway round marks the phase's midpoint, where the reading
// turns from counting up to counting down.
//
// Its tones are black and white, not the face's ink, which turns in the
// middle of twilight rather than at a crossing and would jump the ring there.
//
// Dimmed, for the always-on screen's black, light and dark change places:
// what's dark awake is grey, what's light is left unlit. So by day the part
// run is grey, growing as the dark does awake, and by night the part still
// to run is grey, shrinking as the light sweeps over it.
class PhaseRing {
    // Six o'clock, where the sweep starts, in drawArc's degrees:
    // counterclockwise from three.
    const START = 270;
    const LIGHT = Graphics.COLOR_WHITE;
    const DARK = Graphics.COLOR_BLACK;
    const DIM = Graphics.COLOR_LT_GRAY;
    // As the site's ink is, a little see-through over the sky.
    const ALPHA = 0.96;

    // How far in from the screen's edge the ring reaches, in pixels, so the
    // face can keep the rest of its drawing inside it.
    var inset as Number = 0;

    hidden var _thickness as Number = 0;
    hidden var _centerX as Number = 0;
    hidden var _centerY as Number = 0;
    hidden var _radius as Number = 0;

    function initialize() {
    }

    // Sizes the ring to the screen: a fortieth of its width thick, at least
    // four pixels.
    function layout(dc as Graphics.Dc) as Void {
        var width = dc.getWidth();
        var height = dc.getHeight();
        _thickness = width / 40;
        if (_thickness < 4) {
            _thickness = 4;
        }
        _centerX = width / 2;
        _centerY = height / 2;
        var half = _centerX < _centerY ? _centerX : _centerY;
        // A pen draws centred on the radius, so the ring's outer edge sits
        // on the screen's.
        _radius = half - (_thickness + 1) / 2;
        inset = _thickness;
    }

    // Draws the ring for `now`, between the crossings either side of it: as
    // much of it as the phase has run, in the phase's tone, or `dim`, its
    // dark in grey.
    function draw(dc as Graphics.Dc, previous as HorizonTime.Crossing, next as HorizonTime.Crossing, now as Long, dim as Boolean) as Void {
        var fraction = (now - previous.at).toDouble() / (next.at - previous.at).toDouble();
        var sweep = 360.0d * fraction;
        if (sweep < 0.0d) {
            sweep = 0.0d;
        } else if (sweep > 360.0d) {
            sweep = 360.0d;
        }

        dc.setAntiAlias(true);
        dc.setPenWidth(_thickness);
        var isDay = previous.isSunrise;
        if (!dim) {
            Paint.use(dc, isDay ? DARK : LIGHT, ALPHA);
            drawClockwise(dc, START.toDouble(), sweep);
        } else {
            Paint.use(dc, DIM, 1.0);
            if (isDay) {
                drawClockwise(dc, START.toDouble(), sweep);
            } else {
                drawClockwise(dc, START - sweep, 360.0d - sweep);
            }
        }

        dc.setPenWidth(1);
        dc.setAntiAlias(false);
    }

    // `length` degrees of the ring, clockwise from `from`, in drawArc's
    // degrees.
    hidden function drawClockwise(dc as Graphics.Dc, from as Double, length as Double) as Void {
        if (length >= 360.0d) {
            dc.drawCircle(_centerX, _centerY, _radius);
            return;
        }
        // drawArc reads equal ends as a whole circle, so a sliver under half
        // a degree, at either end of a phase, is left undrawn.
        if (length < 0.5d) {
            return;
        }
        var start = from < 0.0d ? from + 360.0d : from;
        var end = start - length;
        if (end < 0.0d) {
            end += 360.0d;
        }
        dc.drawArc(_centerX, _centerY, _radius, Graphics.ARC_CLOCKWISE, start, end);
    }
}
