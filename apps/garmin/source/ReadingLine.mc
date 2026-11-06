import Toybox.Graphics;
import Toybox.Lang;

// A reading on one line: its digits, and its label's initials beside them,
// smaller, on the same baseline, the two centred together, `5:18 PS`. The
// face draws one awake and another, dimmer and smaller, asleep.
//
// Its fonts are the face's own (scripts/fonts.mjs), sized for each screen
// so the widest reading fits where the face places it, which that script
// checks by laying the line out as place does.
class ReadingLine {
    const INITIALS = ["PR", "TS", "PS", "TR"];

    // The band the line fills.
    var top as Number = 0;
    var height as Number = 0;

    hidden var _digitsFont as Graphics.FontType;
    hidden var _labelFont as Graphics.FontType;
    // How far below the band's top each part's own top sits, so their
    // baselines meet.
    hidden var _digitsOffset as Number = 0;
    hidden var _labelOffset as Number = 0;
    hidden var _space as Number = 0;

    function initialize(digitsFont as Graphics.FontType, labelFont as Graphics.FontType) {
        _digitsFont = digitsFont;
        _labelFont = labelFont;
    }

    // Lays the line out centred on `middle`.
    function place(dc as Graphics.Dc, middle as Number) as Void {
        _space = dc.getTextWidthInPixels(" ", _labelFont);
        var shift = Graphics.getFontAscent(_digitsFont) - Graphics.getFontAscent(_labelFont);
        _digitsOffset = shift < 0 ? -shift : 0;
        _labelOffset = shift > 0 ? shift : 0;
        var digitsBottom = _digitsOffset + dc.getFontHeight(_digitsFont);
        var labelBottom = _labelOffset + dc.getFontHeight(_labelFont);
        height = digitsBottom > labelBottom ? digitsBottom : labelBottom;
        top = middle - height / 2;
    }

    // The line's middle, for a message drawn in its place.
    function middle() as Number {
        return top + height / 2;
    }

    // Draws the reading centred on `x`, in the colour set.
    function draw(dc as Graphics.Dc, x as Number, reading as HorizonTime.Reading) as Void {
        var digits = reading.display;
        var initials = initialsOf(reading);
        var digitsWidth = dc.getTextWidthInPixels(digits, _digitsFont);
        var labelWidth = dc.getTextWidthInPixels(initials, _labelFont);
        var left = x - (digitsWidth + _space + labelWidth) / 2;
        dc.drawText(left, top + _digitsOffset, _digitsFont, digits, Graphics.TEXT_JUSTIFY_LEFT);
        dc.drawText(left + digitsWidth + _space, top + _labelOffset, _labelFont, initials, Graphics.TEXT_JUSTIFY_LEFT);
    }

    // The label's initials, as the iOS app's gutter has them, from which way
    // the reading counts and which crossing it names.
    hidden function initialsOf(reading as HorizonTime.Reading) as String {
        if (reading.isElapsed) {
            return reading.isSunrise ? "PR" : "PS";
        }
        return reading.isSunrise ? "TR" : "TS";
    }
}
