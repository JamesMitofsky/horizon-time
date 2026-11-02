import Toybox.Graphics;
import Toybox.Lang;

// A ring around the screen's edge that fills clockwise from six o'clock
// as the phase under way runs: sunrise to sunset by day, sunset to sunrise
// by night. It's empty at a crossing and full at the next, so half full
// marks the phase's midpoint, where the reading turns from counting up to
// counting down.
//
// Its fill moves a degree every few minutes at most, so the face redraws it
// only on its full updates, never from a partial one.
class PhaseRing {
    const TRACK_COLOR = Graphics.COLOR_DK_GRAY;
    const FILL_COLOR = Graphics.COLOR_WHITE;
    // Six o'clock, where the fill starts, in drawArc's degrees:
    // counterclockwise from three.
    const START = 270;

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
    // four pixels, so it reads alike on a 260 and a 454 pixel screen.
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

    // Draws the ring for `now`, between the crossings either side of it.
    function draw(dc as Graphics.Dc, previous as HorizonTime.Crossing, next as HorizonTime.Crossing, now as Long) as Void {
        var fraction = (now - previous.at).toDouble() / (next.at - previous.at).toDouble();
        var sweep = 360.0d * fraction;

        dc.setAntiAlias(true);
        dc.setPenWidth(_thickness);
        dc.setColor(TRACK_COLOR, Graphics.COLOR_TRANSPARENT);
        dc.drawCircle(_centerX, _centerY, _radius);

        dc.setColor(FILL_COLOR, Graphics.COLOR_TRANSPARENT);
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
