import Toybox.Graphics;
import Toybox.Lang;

// A ring around the screen's edge, light and dark, that turns over
// clockwise from six o'clock as the phase under way runs: by day, sunrise to
// sunset, light sweeps over a ring left all dark by the night; by night,
// sunset to sunrise, dark sweeps over a ring left all light by the day. So
// it never empties: each crossing finds it whole in one tone, and the next
// phase starts sweeping in the other. Halfway round marks the phase's
// midpoint, where the reading turns from counting up to counting down.
//
// Its tones are white and black, not the face's ink, which turns in the
// middle of twilight rather than at a crossing and would jump the ring there.
class PhaseRing {
    // Six o'clock, where the sweep starts, in drawArc's degrees:
    // counterclockwise from three.
    const START = 270;
    const LIGHT = Graphics.COLOR_WHITE;
    const DARK = Graphics.COLOR_BLACK;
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

    // Draws the ring for `now`, between the crossings either side of it:
    // the tone the phase before ended in, whole, and the phase's own tone
    // swept over it as far as the phase has run.
    function draw(dc as Graphics.Dc, previous as HorizonTime.Crossing, next as HorizonTime.Crossing, now as Long) as Void {
        var fraction = (now - previous.at).toDouble() / (next.at - previous.at).toDouble();
        var sweep = 360.0d * fraction;
        var isDay = previous.isSunrise;

        dc.setAntiAlias(true);
        dc.setPenWidth(_thickness);
        Paint.use(dc, isDay ? DARK : LIGHT, ALPHA);
        dc.drawCircle(_centerX, _centerY, _radius);

        Paint.use(dc, isDay ? LIGHT : DARK, ALPHA);
        if (sweep >= 360.0d) {
            dc.drawCircle(_centerX, _centerY, _radius);
        } else if (sweep >= 0.5d) {
            // drawArc reads equal ends as a whole circle, so a sliver under
            // half a degree, just after a crossing, is left undrawn.
            var end = START - sweep;
            if (end < 0) {
                end += 360.0d;
            }
            dc.drawArc(_centerX, _centerY, _radius, Graphics.ARC_CLOCKWISE, START, end);
        }

        dc.setPenWidth(1);
        dc.setAntiAlias(false);
    }
}
