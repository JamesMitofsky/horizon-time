import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;

// The site's sky behind the face while it's awake: the glow round the sun's
// place (Sky.Scene), the site's stars by night, and its clouds drifting
// across, a pixel or so a second.
//
// The glow changes no faster than the sun moves, so it's painted into a
// bitmap once for each scene the face computes, a minute apart, and each
// second's redraw copies it. Toybox has no gradients, so the glow is painted
// as rings of colour round the sun's place, from the far edge of the screen
// in, each a little wider than the step between them so none leaves a gap.
// Its stops are blended in gamma-encoded sRGB, as a CSS gradient's are.
//
// A watch face can't run animations, only redraw once a second awake, so
// the stars don't twinkle as the site's do: stepped once a second, a
// twinkle would flicker. The clouds drift slowly enough that a second's
// step is a pixel or two.
//
// Clouds are drawn as their images' traced outlines (CloudShapes.mc),
// since Toybox can fill a shape at any alpha but can't fade an image: the
// outline in the shade of the image's underside, then drawn in a little and
// raised in its lighter body, so the shade shows along the bottom as the
// watercolour's does. As on the site, a cloud hides the stars behind it,
// which it is too faint at night to hide by being drawn over them.
class SkyPainter {
    // How many of the site's stars the face shows, the first of them, which
    // are spread evenly however many are taken. The site shows as many as
    // fit its window at one a 22,000 square CSS pixels, which on a watch
    // would be two or three; this many fill the face as a night sky.
    const STAR_COUNT = 20;
    // Screen pixels to each of the site's CSS pixels, for a star's size: about
    // the 965's pixel density against a phone's CSS pixel.
    const STAR_SCALE = 1.5;
    // A star dimmer than this, of 255, isn't drawn.
    const STAR_MIN_ALPHA = 4;
    // The width of each ring of the glow, in pixels.
    const GLOW_STEP = 2;
    // A cloud's body, against its outline: drawn in by this much about the
    // outline's middle, and raised by this much of the cloud's width.
    const BODY_SCALE = 0.9;
    const BODY_RISE = 0.03;

    hidden var _width as Number = 0;
    hidden var _height as Number = 0;
    hidden var _stars as Array<Sky.Star>;
    hidden var _clouds as Array<Sky.Cloud>;
    // Each star's centre and radius on the screen, laid out once.
    hidden var _starX as Array<Number> = [] as Array<Number>;
    hidden var _starY as Array<Number> = [] as Array<Number>;
    hidden var _starRadius as Array<Number> = [] as Array<Number>;
    // A sparkle's outline, its four rays drawn in toward the centre, in a
    // box from -1 to 1 each way.
    hidden var _sparkle as Array<Array<Float>>;

    // Each cloud's bounds on the screen this redraw, [left, top, right,
    // bottom], so most stars can be ruled out from under it at a glance.
    hidden var _cloudBounds as Array<Array<Float>> = [] as Array<Array<Float>>;

    // The glow, painted, and the scene it was painted for.
    hidden var _glow as Graphics.BufferedBitmapReference or Null = null;
    hidden var _glowScene as Sky.Scene or Null = null;

    function initialize() {
        _stars = Sky.stars(STAR_COUNT);
        _clouds = Sky.clouds();
        _sparkle = sparkleOutline();
    }

    function layout(dc as Graphics.Dc) as Void {
        _width = dc.getWidth();
        _height = dc.getHeight();
        _starX = [] as Array<Number>;
        _starY = [] as Array<Number>;
        _starRadius = [] as Array<Number>;
        for (var i = 0; i < _stars.size(); i++) {
            var star = _stars[i];
            _starX.add((star.left / 100.0d * _width).toNumber());
            _starY.add((star.top / 100.0d * _height).toNumber());
            var radius = (star.size * STAR_SCALE / 2.0).toNumber();
            _starRadius.add(radius < 1 ? 1 : radius);
        }
        // The screen's size may have changed the glow's rings.
        _glowScene = null;
    }

    // Paints `scene` over the whole screen, its clouds where they are
    // `seconds` into their drift: the clock's Unix seconds.
    function draw(dc as Graphics.Dc, scene as Sky.Scene, seconds as Long) as Void {
        drawGlow(dc, scene);
        var outlines = cloudOutlines(seconds);
        drawStars(dc, scene, outlines);
        drawClouds(dc, scene, outlines);
    }

    // MARK: The glow

    hidden function drawGlow(dc as Graphics.Dc, scene as Sky.Scene) as Void {
        var bitmap = glowBitmap();
        if (bitmap == null) {
            // No graphics memory to spare: the sky's colour behind the
            // reading, flat, rather than no sky.
            dc.setColor(scene.color, scene.color);
            dc.clear();
            return;
        }
        if (scene != _glowScene || !bitmap.isCached()) {
            paintGlow(bitmap.getDc(), scene);
            _glowScene = scene;
        }
        dc.drawBitmap(0, 0, bitmap);
    }

    // The glow's bitmap, made the first time and again whenever the system
    // has taken its memory back, or null if there's none to make it in.
    hidden function glowBitmap() as Graphics.BufferedBitmap or Null {
        var reference = _glow;
        if (reference == null) {
            try {
                reference = Graphics.createBufferedBitmap({
                    :width => _width,
                    :height => _height
                });
            } catch (error) {
                return null;
            }
            _glow = reference;
            _glowScene = null;
        }
        return reference.get() as Graphics.BufferedBitmap or Null;
    }

    // Rings of the glow's colour round the sun's place, which is often off
    // the screen, from the farthest part of the screen to the nearest. On a
    // round screen those are the sun's distance from its middle, plus and
    // minus its radius; the glow's own reach is to a square's corner, so it
    // never runs short of them.
    hidden function paintGlow(dc as Graphics.Dc, scene as Sky.Scene) as Void {
        var cx = scene.glowX * _width;
        var cy = scene.glowY * _height;
        var reach = scene.glowReach * _width;
        var radius = _width / 2.0;
        var dx = cx - _width / 2.0;
        var dy = cy - _height / 2.0;
        var distance = Math.sqrt(dx * dx + dy * dy);
        var far = Math.ceil(distance + radius).toNumber();
        var near = Math.floor(distance - radius).toNumber();
        if (near < 0) {
            near = 0;
        }

        dc.setAntiAlias(false);
        var outer = glowAt(scene, far / reach);
        dc.setColor(outer, outer);
        dc.clear();
        dc.setPenWidth(GLOW_STEP + 1);
        var x = cx.toNumber();
        var y = cy.toNumber();
        for (var r = far; r > near; r -= GLOW_STEP) {
            Paint.use(dc, glowAt(scene, r / reach), 1.0);
            dc.drawCircle(x, y, r);
        }
        if (near == 0) {
            Paint.use(dc, glowAt(scene, 0.0), 1.0);
            dc.fillCircle(x, y, GLOW_STEP);
        }
        dc.setPenWidth(1);
    }

    // The glow's colour `t` of the way from the sun's place to its reach,
    // between the two stops either side, and the last stop past it.
    hidden function glowAt(scene as Sky.Scene, t as Float or Double) as Number {
        var stops = scene.glow;
        var last = stops.size() - 1;
        var position = t * last;
        if (position >= last) {
            return stops[last];
        }
        if (position <= 0) {
            return stops[0];
        }
        var i = position.toNumber();
        return Paint.mix(stops[i], stops[i + 1], (position - i).toFloat());
    }

    // MARK: Stars

    hidden function drawStars(dc as Graphics.Dc, scene as Sky.Scene, clouds as Array<Array<Graphics.Point2D>>) as Void {
        if (scene.stars <= 0.0d) {
            return;
        }
        dc.setAntiAlias(true);
        for (var i = 0; i < _stars.size(); i++) {
            var star = _stars[i];
            var alpha = (star.brightness * scene.stars).toFloat();
            if (alpha * 255 < STAR_MIN_ALPHA) {
                continue;
            }
            var x = _starX[i];
            var y = _starY[i];
            if (isCovered(x, y, clouds)) {
                continue;
            }
            var radius = _starRadius[i];
            if (star.sparkle) {
                // Its rays over a faint glow.
                Paint.use(dc, star.tint, alpha * 0.25);
                dc.fillCircle(x, y, radius / 2);
                Paint.use(dc, star.tint, alpha);
                dc.fillPolygon(placed(_sparkle, x, y, radius));
            } else {
                // A point of light in a soft halo.
                Paint.use(dc, star.tint, alpha * 0.2);
                dc.fillCircle(x, y, radius * 2);
                Paint.use(dc, star.tint, alpha);
                dc.fillCircle(x, y, radius);
            }
        }
    }

    // The site's sparkle (SPARKLE_PATH): four rays, each side a curve drawn
    // in toward the centre, here as points along each curve.
    hidden function sparkleOutline() as Array<Array<Float>> {
        // One side, tip (0, -1) to tip (1, 0), both control points at
        // (0.07, -0.07): a cubic Bézier, sampled.
        var steps = 4;
        var points = [] as Array<Array<Float>>;
        for (var ray = 0; ray < 4; ray++) {
            for (var s = 0; s < steps; s++) {
                var t = s.toFloat() / steps;
                var u = 1 - t;
                var bx = 3 * u * u * t * 0.07 + 3 * u * t * t * 0.07 + t * t * t;
                var by = -u * u * u - 3 * u * u * t * 0.07 - 3 * u * t * t * 0.07;
                // Turned a quarter clockwise for each ray.
                var x = bx;
                var y = by;
                for (var q = 0; q < ray; q++) {
                    var turned = -y;
                    y = x;
                    x = turned;
                }
                points.add([x, y] as Array<Float>);
            }
        }
        return points;
    }

    // `outline`, scaled by `scale` and centred on (x, y), for fillPolygon.
    hidden function placed(outline as Array<Array<Float>>, x as Number, y as Number, scale as Number) as Array<Graphics.Point2D> {
        var points = [] as Array<Graphics.Point2D>;
        for (var i = 0; i < outline.size(); i++) {
            points.add([x + outline[i][0] * scale, y + outline[i][1] * scale] as Graphics.Point2D);
        }
        return points;
    }

    // MARK: Clouds

    // Each cloud's outline on the screen `seconds` into its drift, or none
    // where it's off the screen.
    hidden function cloudOutlines(seconds as Long) as Array<Array<Graphics.Point2D>> {
        var outlines = [] as Array<Array<Graphics.Point2D>>;
        _cloudBounds = [] as Array<Array<Float>>;
        for (var i = 0; i < _clouds.size(); i++) {
            var cloud = _clouds[i];
            var left = (cloud.left(seconds) / 100.0d * _width).toFloat();
            var width = (cloud.width / 100.0d * _width).toFloat();
            var top = (cloud.top / 100.0d * _height).toFloat();
            if (left >= _width || left + width <= 0) {
                outlines.add([] as Array<Graphics.Point2D>);
                _cloudBounds.add([0.0, 0.0, 0.0, 0.0] as Array<Float>);
                continue;
            }
            var shape = CloudShapes.outline(cloud.image);
            var points = [] as Array<Graphics.Point2D>;
            for (var p = 0; p < shape.size(); p++) {
                points.add([left + shape[p][0] * width, top + shape[p][1] * width] as Graphics.Point2D);
            }
            outlines.add(points);
            // An image's outline lies within its width, and its height is
            // never more than that.
            _cloudBounds.add([left, top, left + width, top + width] as Array<Float>);
        }
        return outlines;
    }

    hidden function drawClouds(dc as Graphics.Dc, scene as Sky.Scene, outlines as Array<Array<Graphics.Point2D>>) as Void {
        dc.setAntiAlias(true);
        for (var i = 0; i < _clouds.size(); i++) {
            var points = outlines[i];
            if (points.size() == 0) {
                continue;
            }
            var cloud = _clouds[i];
            var alpha = (cloud.opacity * scene.clouds).toFloat() * CloudShapes.opacity(cloud.image);
            Paint.use(dc, CloudShapes.shade(cloud.image), alpha);
            dc.fillPolygon(points);
            Paint.use(dc, CloudShapes.light(cloud.image), alpha);
            dc.fillPolygon(body(points, (cloud.width / 100.0d * _width).toFloat()));
        }
    }

    // A cloud's body: its outline drawn in about the middle of its bounds
    // and raised, for a cloud `width` pixels wide.
    hidden function body(outline as Array<Graphics.Point2D>, width as Float) as Array<Graphics.Point2D> {
        var left = outline[0][0];
        var right = left;
        var top = outline[0][1];
        var bottom = top;
        for (var i = 1; i < outline.size(); i++) {
            var x = outline[i][0];
            var y = outline[i][1];
            left = x < left ? x : left;
            right = x > right ? x : right;
            top = y < top ? y : top;
            bottom = y > bottom ? y : bottom;
        }
        var cx = (left + right) / 2;
        var cy = (top + bottom) / 2;
        var rise = BODY_RISE * width;
        var points = [] as Array<Graphics.Point2D>;
        for (var i = 0; i < outline.size(); i++) {
            points.add([cx + (outline[i][0] - cx) * BODY_SCALE, cy + (outline[i][1] - cy) * BODY_SCALE - rise] as Graphics.Point2D);
        }
        return points;
    }

    // Whether (x, y) is inside any of the clouds' outlines, by counting the
    // edges a ray from it to the right crosses.
    hidden function isCovered(x as Number, y as Number, outlines as Array<Array<Graphics.Point2D>>) as Boolean {
        for (var c = 0; c < outlines.size(); c++) {
            var bounds = _cloudBounds[c];
            if (x < bounds[0] || x > bounds[2] || y < bounds[1] || y > bounds[3]) {
                continue;
            }
            var points = outlines[c];
            var inside = false;
            var j = points.size() - 1;
            for (var i = 0; i < points.size(); i++) {
                var yi = points[i][1];
                var yj = points[j][1];
                if ((yi > y) != (yj > y)) {
                    var xi = points[i][0];
                    var xj = points[j][0];
                    if (x < xi + (y - yi) * (xj - xi) / (yj - yi)) {
                        inside = !inside;
                    }
                }
                j = i;
            }
            if (inside) {
                return true;
            }
        }
        return false;
    }
}
