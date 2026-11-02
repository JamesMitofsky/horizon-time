import Toybox.Graphics;
import Toybox.Lang;

// Colours for drawing, see-through ones included.
//
// A Dc has three colours a draw can take: setColor's foreground, which text
// uses, and setStroke's and setFill's, which lines and shapes take in its
// place once they're set, and which alone carry alpha. Once set they stay
// set, so a shape drawn after a see-through one would come out see-through
// too. Every draw on the face sets its colour through `use`, which sets all
// three alike.
module Paint {
    // Sets every draw's colour to `rgb`, 0xRRGGBB, at `alpha`, 0–1.
    function use(dc as Graphics.Dc, rgb as Number, alpha as Float) as Void {
        var a = (alpha * 255.0 + 0.5).toNumber();
        if (a < 0) {
            a = 0;
        } else if (a > 255) {
            a = 255;
        }
        var argb = Graphics.createColor(a, (rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff);
        dc.setColor(rgb, Graphics.COLOR_TRANSPARENT);
        dc.setStroke(argb);
        dc.setFill(argb);
    }

    // `from` moved `t` of the way to `to`, 0xRRGGBB, channel by channel:
    // one colour seen through another, as a see-through one composites.
    function mix(from as Number, to as Number, t as Float) as Number {
        return (mixChannel(from >> 16, to >> 16, t) << 16)
            | (mixChannel(from >> 8, to >> 8, t) << 8)
            | mixChannel(from, to, t);
    }

    function mixChannel(from as Number, to as Number, t as Float) as Number {
        var a = from & 0xff;
        var b = to & 0xff;
        return (a + (b - a) * t + 0.5).toNumber();
    }
}
