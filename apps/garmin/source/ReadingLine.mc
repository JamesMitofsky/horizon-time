import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;

// A reading on one line: its digits, and its label's initials beside them,
// smaller, on the same baseline, the two centred together, `5:18 PS`. The
// face draws one awake and another, dimmer and smaller, asleep on a screen
// that burns in.
//
// `fit` picks the largest digits font whose widest reading fits the screen
// where the line will sit, so the face lays itself out on any screen size;
// on a round one, that's the width of the circle at the line's farther
// edge from the middle, less anything drawn around the screen's edge.
class ReadingLine {
    // The widest a reading's digits get: two-digit hours, in fonts whose
    // digits are all one width.
    const WIDEST_DIGITS = "00:00";
    const INITIALS = ["PR", "TS", "PS", "TR"];

    // The band the line fills, so a partial update can repaint just it.
    var top as Number = 0;
    var height as Number = 0;

    hidden var _digitsFont as Graphics.FontDefinition;
    hidden var _labelFont as Graphics.FontDefinition;
    // How far below the band's top each part's own top sits, so their
    // baselines meet.
    hidden var _digitsOffset as Number = 0;
    hidden var _labelOffset as Number = 0;
    hidden var _space as Number = 0;

    function initialize(labelFont as Graphics.FontDefinition) {
        _labelFont = labelFont;
        _digitsFont = labelFont;
    }

    // Lays the line out with `below` pixels of the face's stack beneath it,
    // the stack centred on the screen, trying each of `digitsFonts`, largest
    // first, and keeping the first whose widest reading, plus `margin`, fits
    // `inset` pixels in from the screen's edge. If none fits, it keeps the
    // last.
    function fit(dc as Graphics.Dc, digitsFonts as Array<Graphics.FontDefinition>, below as Number, margin as Number, inset as Number) as Void {
        _space = dc.getTextWidthInPixels(" ", _labelFont);
        var labelWidth = 0;
        for (var i = 0; i < INITIALS.size(); i++) {
            var width = dc.getTextWidthInPixels(INITIALS[i], _labelFont);
            if (width > labelWidth) {
                labelWidth = width;
            }
        }
        var labelAscent = Graphics.getFontAscent(_labelFont);
        var labelHeight = dc.getFontHeight(_labelFont);

        for (var i = 0; i < digitsFonts.size(); i++) {
            var font = digitsFonts[i];
            var shift = Graphics.getFontAscent(font) - labelAscent;
            _digitsFont = font;
            _digitsOffset = shift < 0 ? -shift : 0;
            _labelOffset = shift > 0 ? shift : 0;
            var digitsBottom = _digitsOffset + dc.getFontHeight(font);
            var labelBottom = _labelOffset + labelHeight;
            height = digitsBottom > labelBottom ? digitsBottom : labelBottom;
            top = (dc.getHeight() - (height + below)) / 2;

            var width = dc.getTextWidthInPixels(WIDEST_DIGITS, font) + _space + labelWidth + margin;
            if (width <= room(dc, inset)) {
                return;
            }
        }
    }

    // The line's middle, for a message drawn in its place.
    function middle() as Number {
        return top + height / 2;
    }

    // Draws the reading centred on `x`, moved down by `dy`, in the colour set.
    function draw(dc as Graphics.Dc, x as Number, dy as Number, reading as HorizonTime.Reading) as Void {
        var digits = reading.display;
        var initials = initialsOf(reading);
        var digitsWidth = dc.getTextWidthInPixels(digits, _digitsFont);
        var labelWidth = dc.getTextWidthInPixels(initials, _labelFont);
        var left = x - (digitsWidth + _space + labelWidth) / 2;
        dc.drawText(left, top + _digitsOffset + dy, _digitsFont, digits, Graphics.TEXT_JUSTIFY_LEFT);
        dc.drawText(left + digitsWidth + _space, top + _labelOffset + dy, _labelFont, initials, Graphics.TEXT_JUSTIFY_LEFT);
    }

    // The label's initials, as the iOS app's gutter has them, from which way
    // the reading counts and which crossing it names, so a partial update
    // compares no strings.
    hidden function initialsOf(reading as HorizonTime.Reading) as String {
        if (reading.isElapsed) {
            return reading.isSunrise ? "PR" : "PS";
        }
        return reading.isSunrise ? "TR" : "TS";
    }

    // How wide the screen is across the band, `inset` pixels in from its
    // edge: all of that on a square screen, on a round one the width of the
    // circle `inset` in from the edge at the band's edge farther from the
    // middle. Everything within it is clear of what's drawn around the edge.
    function room(dc as Graphics.Dc, inset as Number) as Number {
        var width = dc.getWidth();
        if (System.getDeviceSettings().screenShape != System.SCREEN_SHAPE_ROUND) {
            return width - 2 * inset;
        }
        var center = dc.getHeight() / 2.0;
        var radius = width / 2.0 - inset;
        var upper = (top - center).abs();
        var lower = (top + height - center).abs();
        var farther = upper > lower ? upper : lower;
        if (farther >= radius) {
            return 0;
        }
        return (2 * Math.sqrt(radius * radius - farther * farther)).toNumber();
    }
}
