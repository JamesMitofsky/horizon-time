import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;

// The site's sky behind the face while it's awake: the glow round the sun's
// place (Sky.Scene), the site's stars by night, and its clouds drifting
// across, a pixel or so a second, when and where CloudDrift has them cross,
// so that two or more are always in view.
//
// The glow changes no faster than the sun moves, so it's painted into a
// bitmap once for each scene the face computes, a minute apart, and each
// second's redraw copies it. Toybox has no gradients, so the glow is painted
// as rings of colour round the sun's place, from the far edge of the screen
// in, each a little wider than the step between them so none leaves a gap,
// into a bitmap a quarter the screen's size that is then smoothed up to it.
// Its stops are blended in gamma-encoded sRGB, as a CSS gradient's are.
//
// A watch face can't run animations, only redraw once a second awake, so
// the stars don't twinkle as the site's do: stepped once a second, a
// twinkle would flicker. The clouds drift slowly enough that a second's
// step is a pixel or two.
//
// Everything that doesn't move is laid out once: the stars' places and
// sparkles, and each cloud's outline and body at its size, so a second's
// redraw only slides each cloud's points along to where its drift has
// reached, in place, making nothing new, and moves them to a new row only
// when a new pass begins, out of sight.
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
    // the 965's pixel density against a phone's CSS pixel. A star keeps
    // this size in pixels on every screen, a point of light being the size
    // it is, where the rest of the sky scales with the screen.
    const STAR_SCALE = 1.5;
    // A star dimmer than this, of 255, isn't drawn.
    const STAR_MIN_ALPHA = 4;
    // The glow is sketched this many times smaller than the screen, then
    // smoothed up to size.
    const GLOW_SCALE = 4;
    // The step between the glow's rings, in the sketch's pixels.
    const GLOW_STEP = 1;
    // A cloud's body, against its outline: drawn in by this much about the
    // outline's middle, and raised by this much of the cloud's width.
    const BODY_SCALE = 0.9;
    const BODY_RISE = 0.03;

    hidden var _width as Number = 0;
    hidden var _height as Number = 0;
    hidden var _stars as Array<Sky.Star>;
    hidden var _tracks as Array<CloudDrift.Track>;
    // Each star's centre and radius on the screen, laid out once.
    hidden var _starX as Array<Number> = [] as Array<Number>;
    hidden var _starY as Array<Number> = [] as Array<Number>;
    hidden var _starRadius as Array<Number> = [] as Array<Number>;
    // A sparkle's outline, its four rays drawn in toward the centre, in a
    // box from -1 to 1 each way.
    hidden var _sparkle as Array<Array<Float>>;
    // Each star's sparkle on the screen, or null for a dot.
    hidden var _starShape as Array<Array<Graphics.Point2D> or Null> = [] as Array<Array<Graphics.Point2D> or Null>;

    // Each cloud, laid out at its size: its width, its outline's and body's
    // points as offsets from its top-left corner, and the two polygons
    // drawn, their y moved for each pass's row and their x each redraw.
    hidden var _cloudWidth as Array<Float> = [] as Array<Float>;
    hidden var _outlineX as Array<Array<Float>> = [] as Array<Array<Float>>;
    hidden var _outlineY as Array<Array<Float>> = [] as Array<Array<Float>>;
    hidden var _bodyX as Array<Array<Float>> = [] as Array<Array<Float>>;
    hidden var _bodyY as Array<Array<Float>> = [] as Array<Array<Float>>;
    hidden var _outline as Array<Array<Graphics.Point2D>> = [] as Array<Array<Graphics.Point2D>>;
    hidden var _body as Array<Array<Graphics.Point2D>> = [] as Array<Array<Graphics.Point2D>>;
    // Each cloud's pass its polygons are placed for, or null before the
    // first, and that pass's row, as a percentage of the screen's height
    // and in pixels.
    hidden var _cloudPass as Array<Long or Null> = [] as Array<Long or Null>;
    hidden var _cloudRow as Array<Double> = [] as Array<Double>;
    hidden var _cloudTop as Array<Float> = [] as Array<Float>;
    // Each cloud's left edge this redraw, and whether any of it is on the
    // screen.
    hidden var _cloudLeft as Array<Float> = [] as Array<Float>;
    hidden var _cloudShown as Array<Boolean> = [] as Array<Boolean>;
    // Each cloud's colours, from its image.
    hidden var _cloudShade as Array<Number> = [] as Array<Number>;
    hidden var _cloudLight as Array<Number> = [] as Array<Number>;
    hidden var _cloudOpacity as Array<Float> = [] as Array<Float>;

    // The glow, painted, and the scene it was painted for.
    hidden var _glow as Graphics.BufferedBitmapReference or Null = null;
    hidden var _glowScene as Sky.Scene or Null = null;
    // The glow sketched small, to be smoothed up into _glow.
    hidden var _sketch as Graphics.BufferedBitmapReference or Null = null;

    function initialize() {
        _stars = Sky.stars(STAR_COUNT);
        _tracks = CloudDrift.tracks();
        _sparkle = sparkleOutline();
    }

    function layout(dc as Graphics.Dc) as Void {
        _width = dc.getWidth();
        _height = dc.getHeight();
        _starX = [] as Array<Number>;
        _starY = [] as Array<Number>;
        _starRadius = [] as Array<Number>;
        _starShape = [] as Array<Array<Graphics.Point2D> or Null>;
        for (var i = 0; i < _stars.size(); i++) {
            var star = _stars[i];
            var x = (star.left / 100.0d * _width).toNumber();
            var y = (star.top / 100.0d * _height).toNumber();
            var radius = (star.size * STAR_SCALE / 2.0).toNumber();
            radius = radius < 1 ? 1 : radius;
            _starX.add(x);
            _starY.add(y);
            _starRadius.add(radius);
            _starShape.add(star.sparkle ? placed(_sparkle, x, y, radius) : null);
        }
        layoutClouds();
        // The screen's size may have changed the glow's rings.
        _glowScene = null;
    }

    // Each cloud's outline and body at its size on this screen, with their
    // polygons made once, to be placed by cloudsAt.
    hidden function layoutClouds() as Void {
        _cloudWidth = [] as Array<Float>;
        _outlineX = [] as Array<Array<Float>>;
        _outlineY = [] as Array<Array<Float>>;
        _bodyX = [] as Array<Array<Float>>;
        _bodyY = [] as Array<Array<Float>>;
        _outline = [] as Array<Array<Graphics.Point2D>>;
        _body = [] as Array<Array<Graphics.Point2D>>;
        _cloudPass = [] as Array<Long or Null>;
        _cloudRow = [] as Array<Double>;
        _cloudTop = [] as Array<Float>;
        _cloudLeft = [] as Array<Float>;
        _cloudShown = [] as Array<Boolean>;
        _cloudShade = [] as Array<Number>;
        _cloudLight = [] as Array<Number>;
        _cloudOpacity = [] as Array<Float>;
        for (var i = 0; i < _tracks.size(); i++) {
            var cloud = _tracks[i].cloud;
            var width = (cloud.width / 100.0d * _width).toFloat();
            var shape = CloudShapes.outline(cloud.image);
            var count = shape.size();

            // The outline, from the cloud's top-left corner, and its bounds.
            var outlineX = new [count] as Array<Float>;
            var outlineY = new [count] as Array<Float>;
            var minX = shape[0][0] * width;
            var maxX = minX;
            var minY = shape[0][1] * width;
            var maxY = minY;
            for (var p = 0; p < count; p++) {
                var x = shape[p][0] * width;
                var y = shape[p][1] * width;
                outlineX[p] = x;
                outlineY[p] = y;
                minX = x < minX ? x : minX;
                maxX = x > maxX ? x : maxX;
                minY = y < minY ? y : minY;
                maxY = y > maxY ? y : maxY;
            }

            // Its body: the outline drawn in about the middle of its bounds
            // and raised.
            var cx = (minX + maxX) / 2;
            var cy = (minY + maxY) / 2;
            var rise = BODY_RISE * width;
            var bodyX = new [count] as Array<Float>;
            var bodyY = new [count] as Array<Float>;
            var outline = new [count] as Array<Graphics.Point2D>;
            var body = new [count] as Array<Graphics.Point2D>;
            for (var p = 0; p < count; p++) {
                bodyX[p] = cx + (outlineX[p] - cx) * BODY_SCALE;
                bodyY[p] = cy + (outlineY[p] - cy) * BODY_SCALE - rise;
                outline[p] = [outlineX[p], outlineY[p]] as Graphics.Point2D;
                body[p] = [bodyX[p], bodyY[p]] as Graphics.Point2D;
            }

            _cloudWidth.add(width);
            _outlineX.add(outlineX);
            _outlineY.add(outlineY);
            _bodyX.add(bodyX);
            _bodyY.add(bodyY);
            _outline.add(outline);
            _body.add(body);
            _cloudPass.add(null);
            _cloudRow.add(0.0d);
            _cloudTop.add(0.0);
            _cloudLeft.add(0.0);
            _cloudShown.add(false);
            _cloudShade.add(CloudShapes.shade(cloud.image));
            _cloudLight.add(CloudShapes.light(cloud.image));
            _cloudOpacity.add(CloudShapes.opacity(cloud.image));
        }
    }

    // Paints `scene` over the whole screen, its clouds where they are
    // `seconds` into their drift: the clock's Unix seconds.
    function draw(dc as Graphics.Dc, scene as Sky.Scene, seconds as Long) as Void {
        drawGlow(dc, scene);
        cloudsAt(seconds);
        drawStars(dc, scene);
        drawClouds(dc, scene);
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

    // The glow's bitmap, the screen's size, made the first time and again
    // whenever the system has taken its memory back, or null if there's none
    // to make it in.
    hidden function glowBitmap() as Graphics.BufferedBitmap or Null {
        var reference = _glow;
        if (reference == null) {
            reference = newBitmap(_width, _height);
            if (reference == null) {
                return null;
            }
            _glow = reference;
            _glowScene = null;
        }
        return reference.get() as Graphics.BufferedBitmap or Null;
    }

    // The bitmap the glow is sketched in, GLOW_SCALE times smaller than the
    // screen and a pixel over each way, so that smoothing it up to size
    // never runs off its edge: made as the glow's is, or null.
    hidden function sketchBitmap() as Graphics.BufferedBitmap or Null {
        var reference = _sketch;
        if (reference == null) {
            reference = newBitmap(_width / GLOW_SCALE + 2, _height / GLOW_SCALE + 2);
            if (reference == null) {
                return null;
            }
            _sketch = reference;
        }
        return reference.get() as Graphics.BufferedBitmap or Null;
    }

    hidden function newBitmap(width as Number, height as Number) as Graphics.BufferedBitmapReference or Null {
        try {
            return Graphics.createBufferedBitmap({
                :width => width,
                :height => height
            });
        } catch (error) {
            return null;
        }
    }

    // Paints the glow into `dc`, the screen's size. It's sketched in rings
    // GLOW_SCALE times smaller, a sixteenth of the pixels and a quarter of
    // the rings, then drawn up to size smoothed, which blends ring into
    // ring where drawn at full size they'd step. With no memory for the
    // sketch, it's drawn in rings at full size.
    hidden function paintGlow(dc as Graphics.Dc, scene as Sky.Scene) as Void {
        var sketch = sketchBitmap();
        if (sketch == null) {
            paintRings(dc, scene, 1);
            return;
        }
        paintRings(sketch.getDc(), scene, GLOW_SCALE);
        var transform = new Graphics.AffineTransform();
        transform.scale(GLOW_SCALE.toFloat(), GLOW_SCALE.toFloat());
        dc.drawBitmap2(0, 0, sketch, {
            :transform => transform,
            :filterMode => Graphics.FILTER_MODE_BILINEAR
        });
    }

    // Rings of the glow's colour round the sun's place, which is often off
    // the screen, from the farthest part of the screen to the nearest, into
    // `dc` at `scale` screen pixels to its one. On a round screen those are
    // the sun's distance from its middle, plus and minus its radius; the
    // glow's own reach is to a square's corner, so it never runs short of
    // them.
    hidden function paintRings(dc as Graphics.Dc, scene as Sky.Scene, scale as Number) as Void {
        var width = _width.toFloat() / scale;
        var height = _height.toFloat() / scale;
        var cx = scene.glowX * width;
        var cy = scene.glowY * height;
        var reach = scene.glowReach * width;
        var radius = width / 2.0;
        var dx = cx - width / 2.0;
        var dy = cy - height / 2.0;
        var distance = Math.sqrt(dx * dx + dy * dy);
        // A ring past the screen's edge, for the sketch's pixel over.
        var far = Math.ceil(distance + radius).toNumber() + 1;
        var near = Math.floor(distance - radius).toNumber() - 1;
        if (near < 0) {
            near = 0;
        }

        dc.setAntiAlias(false);
        var outer = glowAt(scene, far / reach);
        dc.setColor(outer, outer);
        dc.clear();
        var x = cx.toNumber();
        var y = cy.toNumber();
        // Neighbouring rings are often the same colour, the whole sky at
        // night, so each run of them is drawn as one wide ring, covering
        // what its rings would have, and a run in the colour the bitmap was
        // cleared to, from the far edge in, isn't drawn at all.
        var runColor = outer;
        var runOuter = far;
        var runInner = far;
        for (var r = far; r > near; r -= GLOW_STEP) {
            var color = glowAt(scene, r / reach);
            if (color != runColor) {
                drawGlowRun(dc, x, y, runColor, runOuter, runInner, runOuter == far && runColor == outer);
                runColor = color;
                runOuter = r;
            }
            runInner = r;
        }
        drawGlowRun(dc, x, y, runColor, runOuter, runInner, runOuter == far && runColor == outer);
        if (near == 0) {
            Paint.use(dc, glowAt(scene, 0.0), 1.0);
            dc.fillCircle(x, y, GLOW_STEP);
        }
        dc.setPenWidth(1);
    }

    // Rings of the glow from radius `outer` in to `inner`, GLOW_STEP apart
    // and each GLOW_STEP + 1 wide, all `color`: one ring as wide as all of
    // them, unless `skip`.
    hidden function drawGlowRun(dc as Graphics.Dc, x as Number, y as Number, color as Number, outer as Number, inner as Number, skip as Boolean) as Void {
        if (skip) {
            return;
        }
        Paint.use(dc, color, 1.0);
        dc.setPenWidth(outer - inner + GLOW_STEP + 1);
        dc.drawCircle(x, y, (outer + inner) / 2);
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

    hidden function drawStars(dc as Graphics.Dc, scene as Sky.Scene) as Void {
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
            if (isCovered(x, y)) {
                continue;
            }
            var radius = _starRadius[i];
            var shape = _starShape[i];
            if (shape != null) {
                // Its rays over a faint glow.
                Paint.use(dc, star.tint, alpha * 0.25);
                dc.fillCircle(x, y, radius / 2);
                Paint.use(dc, star.tint, alpha);
                dc.fillPolygon(shape);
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

    // Places each cloud's polygons where it is `seconds` into its drift,
    // and notes which are on the screen.
    hidden function cloudsAt(seconds as Long) as Void {
        for (var i = 0; i < _tracks.size(); i++) {
            var track = _tracks[i];
            var pass = track.pass(seconds);
            if (pass != _cloudPass[i]) {
                placeRow(i, track.top(pass));
                _cloudPass[i] = pass;
            }
            var left = (track.left(_cloudRow[i], track.into(seconds)) / 100.0d * _width).toFloat();
            var shown = left < _width && left + _cloudWidth[i] > 0;
            _cloudLeft[i] = left;
            _cloudShown[i] = shown;
            if (!shown) {
                continue;
            }
            var outlineX = _outlineX[i];
            var bodyX = _bodyX[i];
            var outline = _outline[i];
            var body = _body[i];
            for (var p = 0; p < outline.size(); p++) {
                outline[p][0] = left + outlineX[p];
                body[p][0] = left + bodyX[p];
            }
        }
    }

    // Moves cloud `i`'s polygons to the row `top`, a percentage of the
    // screen's height, for a new pass.
    hidden function placeRow(i as Number, top as Double) as Void {
        var y = (top / 100.0d * _height).toFloat();
        var outlineY = _outlineY[i];
        var bodyY = _bodyY[i];
        var outline = _outline[i];
        var body = _body[i];
        for (var p = 0; p < outline.size(); p++) {
            outline[p][1] = y + outlineY[p];
            body[p][1] = y + bodyY[p];
        }
        _cloudRow[i] = top;
        _cloudTop[i] = y;
    }

    hidden function drawClouds(dc as Graphics.Dc, scene as Sky.Scene) as Void {
        dc.setAntiAlias(true);
        for (var i = 0; i < _tracks.size(); i++) {
            if (!_cloudShown[i]) {
                continue;
            }
            var alpha = (_tracks[i].cloud.opacity * scene.clouds).toFloat() * _cloudOpacity[i];
            Paint.use(dc, _cloudShade[i], alpha);
            dc.fillPolygon(_outline[i]);
            Paint.use(dc, _cloudLight[i], alpha);
            dc.fillPolygon(_body[i]);
        }
    }

    // Whether (x, y) is inside any of the clouds' outlines where they are
    // this redraw, by counting the edges a ray from it to the right
    // crosses. An outline lies within its cloud's width, and is never
    // taller than that, so most clouds are ruled out at a glance.
    hidden function isCovered(x as Number, y as Number) as Boolean {
        for (var c = 0; c < _tracks.size(); c++) {
            if (!_cloudShown[c]) {
                continue;
            }
            var left = _cloudLeft[c];
            var top = _cloudTop[c];
            var width = _cloudWidth[c];
            if (x < left || x > left + width || y < top || y > top + width) {
                continue;
            }
            var points = _outline[c];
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
