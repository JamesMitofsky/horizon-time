import Toybox.Lang;
import Toybox.Math;

// When and where the face's clouds cross its round screen, so that at least
// two of them are always in view.
//
// The site lets each cloud drift on its own loop (Sky.Cloud.left), which is
// fine in a browser opened at its still frame. But the face drives the
// clouds by the clock, and those loops never line up, so a wrist could
// glance down at an empty sky: a tenth of the time no cloud is half in
// view, and two fifths of it fewer than two are. The site's four clouds
// can't promise two between them, either: kept mostly clear of the
// reading, the slowest takes eleven minutes to cross, and in that time the
// four are in view for not quite twice as long. So the face adds a fifth.
//
// Each cloud keeps the site's image, size, opacity and speed, larger ones
// faster, and here makes one pass each CYCLE, or for the fastest, two: from
// just off the screen's round edge at its row to just off the other side,
// then nothing until its next pass begins. The passes repeat every CYCLE
// seconds, staggered so that they overlap. Each pass takes a row of its
// own, picked from its cloud's rows by hashing the pass's number, so every
// cycle lays the sky out differently: mostly above or below the reading and
// the clock's time, which sit between about 36% and 64% of the screen's
// height, and now and then behind them.
//
// scripts/check-port.mjs runs this file, and holds it to its promise: at
// every second of the cycle, at least two clouds have at least half their
// outline inside the ring, whichever rows they've taken. Staggering them
// again (or changing a row, a cloud or CYCLE) needs that check to pass;
// the offsets below leave each pass about twenty seconds' slack.
//
// It keeps to the subset of Monkey C the check reads: see AGENTS.md.
module CloudDrift {
    // Seconds every cloud's passes repeat in. Above the slowest cloud's
    // longest pass, which no pass may outlast.
    const CYCLE = 660l;
    // A cloud's outline is never taller than this much of its width
    // (CloudShapes.mc), which the check holds it to.
    const HEIGHT = 0.4525d;
    // Where a cloud's left edge sits between its passes, as a percentage of
    // the screen's width: past its right edge, so it isn't drawn.
    const OFF = 100.0d;

    // One cloud and its passes.
    class Track {
        // The site's cloud: its image, width, opacity and speed. Its top and
        // head are the site's still frame, which the face doesn't use.
        var cloud as Sky.Cloud;
        // The tops a pass can take, as percentages of the screen's height.
        var rows as Array<Double>;
        // Its passes each CYCLE, evenly spaced, and the seconds each lasts
        // from one to the next.
        var passes as Number;
        var period as Long;
        // Seconds into each period the cloud's pass begins, under it.
        var offset as Number;
        // Its drift, as a percentage of the screen's width each second: the
        // site's, which crosses DRIFT_FROM to DRIFT_TO in its duration.
        var speed as Double;
        // Sets its rows' hash apart from the other clouds'.
        var seed as Long;

        function initialize(index as Number, cloud as Sky.Cloud, rows as Array<Double>, passes as Number, offset as Number) {
            self.cloud = cloud;
            self.rows = rows;
            self.passes = passes;
            self.period = CloudDrift.CYCLE / passes.toLong();
            self.offset = offset;
            self.speed = (Sky.DRIFT_TO - Sky.DRIFT_FROM) / cloud.duration.toDouble();
            self.seed = Sky.imul(index.toLong() + 1l, 0x9e3779b1l);
        }

        // The number of the pass `seconds` falls in: the clock's Unix
        // seconds, as the face passes them, so a pass carries on across
        // wakes.
        function pass(seconds as Long) as Long {
            var since = seconds - self.offset.toLong();
            var index = since / self.period;
            // Integer division rounds toward zero: before the epoch's first
            // pass, the pass is the one before.
            if (since < index * self.period) {
                index -= 1l;
            }
            return index;
        }

        // Seconds into its pass `seconds` is, from 0 up to the period.
        function into(seconds as Long) as Long {
            var since = seconds - self.offset.toLong();
            return since - self.pass(seconds) * self.period;
        }

        // The top a pass takes, as a percentage of the screen's height: one
        // of its rows, by a hash of the pass's number (murmur3's finalizer).
        function top(pass as Long) as Double {
            var h = (pass & Sky.MASK) ^ self.seed;
            h = Sky.imul(h ^ (h >> 16), 0x85ebca6bl);
            h = Sky.imul(h ^ (h >> 13), 0xc2b2ae35l);
            h = h ^ (h >> 16);
            return self.rows[(h % self.rows.size().toLong()).toNumber()];
        }

        // Where its left edge sits `into` seconds into a pass at `top`, as a
        // percentage of the screen's width, or OFF once the pass is over.
        // The pass runs from just off the round screen's left edge to just
        // off its right, where the screen is widest across the cloud's
        // height, so it starts and ends out of sight.
        function left(top as Double, into as Long) as Double {
            var width = self.cloud.width;
            var bottom = top + CloudDrift.HEIGHT * width;
            // How far the cloud's nearest row is from the screen's middle.
            var off = 0.0d;
            if (top > 50.0d) {
                off = top - 50.0d;
            } else if (bottom < 50.0d) {
                off = 50.0d - bottom;
            }
            var half = Math.sqrt(2500.0d - off * off);
            var from = 50.0d - half - width;
            var to = 50.0d + half;
            var at = from + self.speed * into.toDouble();
            return at < to ? at : CloudDrift.OFF;
        }
    }

    // The face's clouds: the site's four (Sky.clouds) and a fifth, smaller.
    // Rows are listed above the reading, then below it, then any behind it,
    // which the slowest cloud's long pass leaves no room for.
    function tracks() as Array<Track> {
        var site = Sky.clouds();
        return [
            new Track(0, site[0], [15.0d, 21.0d, 27.0d, 67.0d, 73.0d, 79.0d, 47.0d], 1, 0),
            new Track(1, site[1], [11.0d, 16.0d, 21.0d, 66.0d, 71.0d, 76.0d, 43.0d], 2, 301),
            new Track(2, site[2], [16.0d, 23.0d, 29.0d, 67.0d, 74.0d, 80.0d], 1, 42),
            new Track(3, site[3], [13.0d, 20.0d, 26.0d, 67.0d, 73.0d, 79.0d, 46.0d], 1, 420),
            new Track(4, new Sky.Cloud("cloud-3", 0.0d, 11.0d, 0, 0.4d), [12.0d, 18.0d, 24.0d, 66.0d, 72.0d, 78.0d, 47.0d], 1, 384)
        ];
    }
}
