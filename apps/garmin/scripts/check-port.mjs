/**
 * Holds the watch face's port of Horizon Time to the TypeScript
 * specification's own answers in fixtures/horizon-time.json, on any machine
 * with Node and without Garmin's SDK.
 *
 *   node apps/garmin/scripts/check-port.mjs      # pnpm garmin-check
 *
 * It runs the port's own source, source/SunCalc.mc and source/HorizonTime.mc,
 * by translating it to JavaScript, so there is no second copy of the port to
 * drift from the first. It runs source/Sky.mc against fixtures/sky.json the
 * same way, and source/CloudDrift.mc against the face's own promise: at
 * least two clouds in view at every second. That works because those two files keep to a small
 * subset of Monkey C, listed in AGENTS.md; anything outside it fails here
 * with the line it's on.
 *
 * Monkey C's numbers are emulated rather than borrowed from JavaScript's,
 * since that's where a port to the watch goes wrong: integers (Number, Long)
 * run as BigInts, so they divide as integers and can't overflow unseen,
 * Doubles run as JavaScript numbers, which are the same IEEE doubles, and a
 * Float literal is refused, since one Float in the solar maths costs hours.
 * Mixing an integer into a Double without toDouble() throws, as does handing
 * one to Math, so every conversion in the port is one it states.
 *
 * What it can't check is that the port compiles, or how the watch's own VM
 * and libm behave: scripts/test-simulator.sh runs the port's Connect IQ unit
 * tests against a sample of the same fixtures in Garmin's simulator for that.
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { DEVICES, WIDTHS, resourcesFor } from "./devices.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const SOURCES = [
  "../source/SunCalc.mc",
  "../source/HorizonTime.mc",
  "../source/Sky.mc",
  "../source/CloudDrift.mc",
];
const CLOUD_SHAPES = here("../source/CloudShapes.mc");
const MANIFEST = here("../manifest.xml");
const FIXTURES = here("../../../fixtures/horizon-time.json");
const SKY_FIXTURES = here("../../../fixtures/sky.json");

/** None. The Swift port allows its instants two milliseconds, for the ulp by
    which its libm's sin and friends can differ from V8's, but here the port's
    doubles run through V8's own Math, the same fdlibm the fixtures were
    written with. That can still differ between machines by an ulp (see
    SKY_ULP_TOLERANCE), but instants are whole milliseconds, and an ulp lands
    on the edge of one so rarely that the one time it does is the time to
    regenerate the file. A tolerance would hide an off-by-one in `changesAt`. */
const TOLERANCE_MS = 0n;

/** The sky's allowances, each the least its port's departures from the
    TypeScript need (see source/Sky.mc). Toybox has no tanh or hypot, and the
    port's own differ from V8's by an ulp, which reaches the glow's colours,
    so a channel may be one step of 255 off, and the cloud and star amounts,
    which those also feed, a hair. The clouds' drift goes through no such
    function and must match exactly. Stars are compared to the site's
    values, which it rounds to a hundredth for CSS and the port leaves
    whole: half a hundredth, then. */
const SKY_CHANNEL_STEPS = 1;
const SKY_AMOUNT_TOLERANCE = 1e-12;
const STAR_TOLERANCE = 0.005 + 1e-9;

/** The sun's place and the glow's centre, as a fraction of the value (or
    of 1, near zero). The port computes them exactly as the TypeScript does,
    but fixtures/sky.json is written on one machine and checked on others,
    and V8's sin and friends differ between them by an ulp or so: a file
    written on a Mac sits a few ulps off what Linux computes. The fixtures'
    own check (apps/web/scripts/sky-fixtures.ts) accepts the file within
    this same margin, so this check must too, or a file that passes there
    fails here. It is no wider, so a real departure still shows. */
const SKY_ULP_TOLERANCE = 1e-12;

/** The face's clouds (source/CloudDrift.mc) on each round screen it's made
    for (scripts/devices.mjs): at every second, at least MIN_IN_VIEW of them
    have at least IN_VIEW of their outline's pixels inside the ring, a
    fortieth of the screen thick (source/PhaseRing.mc), and that still holds
    with every pass's time in view cut by MIN_SLACK seconds at each end, so
    no tweak can leave the promise hanging on a pixel's rounding. The drift
    is laid out in percentages of the screen, so only that rounding differs
    from one screen to the next. */
const MIN_IN_VIEW = 2;
const IN_VIEW = 0.5;
const MIN_SLACK = 10;

// MARK: - Monkey C, in the subset the port is written in

class PortError extends Error {}

function tokenize(source, file) {
  const tokens = [];
  const punctuation = [
    "<<",
    ">>",
    "==",
    "!=",
    "<=",
    ">=",
    "&&",
    "||",
    "++",
    "--",
    "+=",
    "-=",
    "*=",
    "/=",
    "%=",
    ..."{}()[];,.?:+-*/%<>=!&|^",
  ];
  let line = 1;
  let i = 0;
  const fail = (message) => {
    throw new PortError(`${file}:${line}: ${message}`);
  };
  while (i < source.length) {
    const c = source[i];
    if (c === "\n") {
      line++;
      i++;
    } else if (/\s/.test(c)) {
      i++;
    } else if (source.startsWith("//", i)) {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) fail("unterminated comment");
      line += source.slice(i, end).split("\n").length - 1;
      i = end + 2;
    } else if (c === '"') {
      let j = i + 1;
      while (j < source.length && source[j] !== '"') {
        if (source[j] === "\\") j++;
        if (source[j] === "\n") fail("unterminated string");
        j++;
      }
      tokens.push({ kind: "string", text: source.slice(i, j + 1), line });
      i = j + 1;
    } else if (/[0-9]/.test(c)) {
      const match = /^(?:0x[0-9a-fA-F]+|[0-9]+(?:\.[0-9]+)?)([a-zA-Z]*)/.exec(
        source.slice(i),
      );
      const [text, suffix] = match;
      const digits = text.slice(0, text.length - suffix.length);
      const isDecimal = digits.includes(".");
      if (suffix === "d") {
        if (!isDecimal) fail(`write ${digits}.0d for a Double literal`);
        tokens.push({ kind: "double", text: digits, line });
      } else if (suffix === "l" || suffix === "") {
        if (isDecimal)
          fail(
            `${text} is a 32-bit Float in Monkey C; write ${digits}d for a Double`,
          );
        tokens.push({ kind: "integer", text: `${digits}n`, line });
      } else {
        fail(`unsupported numeric literal ${text}`);
      }
      i += text.length;
    } else if (/[A-Za-z_]/.test(c)) {
      const [text] = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
      tokens.push({ kind: "name", text, line });
      i += text.length;
    } else {
      const text = punctuation.find((p) => source.startsWith(p, i));
      if (!text) fail(`unexpected character ${JSON.stringify(c)}`);
      tokens.push({ kind: "punct", text, line });
      i += text.length;
    }
  }
  return tokens;
}

/** Translates the port's Monkey C to JavaScript, one module at a time. */
function translate(source, file) {
  const tokens = tokenize(source, file);
  // Each token goes out on its own source line, so an error thrown while the
  // port runs names the line of the .mc file it came from.
  const out = [];
  let outLine = 1;
  // What each open brace opened: a module (with the names it declares), a
  // class body, or any other block.
  const scopes = [];
  // Which open square brackets are `new [n]`, closed with a parenthesis.
  const brackets = [];
  let pending = "block";
  let i = 0;

  const peek = (offset = 0) => tokens[i + offset];
  const is = (token, text) => token && token.text === text;
  const fail = (token, message) => {
    throw new PortError(`${file}:${token ? token.line : "end"}: ${message}`);
  };
  const scope = () => scopes.at(-1);

  /** Skips a type after `as`: a name, dotted and generic, or a union of them. */
  const skipType = () => {
    const skipAtom = () => {
      if (!peek() || peek().kind !== "name") fail(peek(), "expected a type");
      i++;
      while (is(peek(), ".") && peek(1)?.kind === "name") i += 2;
      if (is(peek(), "<")) {
        let depth = 0;
        do {
          if (is(peek(), "<")) depth++;
          if (is(peek(), ">")) depth--;
          // `Array<Array<Double>>` closes two at once, read as a shift.
          if (is(peek(), ">>")) depth -= 2;
          i++;
        } while (depth > 0 && i < tokens.length);
      }
    };
    skipAtom();
    while (is(peek(), "or")) {
      i++;
      skipAtom();
    }
  };

  while (i < tokens.length) {
    const token = peek();
    const { text } = token;
    while (outLine < token.line) {
      out.push("\n");
      outLine++;
    }

    if (token.kind === "integer" || token.kind === "double") {
      out.push(text);
      i++;
      continue;
    }
    if (token.kind === "string") {
      out.push(text);
      i++;
      continue;
    }

    if (token.kind === "name") {
      switch (text) {
        case "import":
        case "using":
          while (i < tokens.length && !is(peek(), ";")) i++;
          i++;
          continue;
        case "as":
          i++;
          skipType();
          continue;
        case "hidden":
        case "private":
        case "protected":
        case "public":
          i++;
          continue;
        case "self":
        case "me":
          out.push("this");
          i++;
          continue;
        case "module": {
          const name = peek(1).text;
          if (scope() && scope().kind !== "module")
            fail(token, "a module inside a class or block");
          scope()?.names.push(name);
          // The module's own brace opens the function's body.
          out.push(`const ${name} = (() =>`);
          pending = { kind: "module", names: [] };
          i += 2;
          continue;
        }
        case "class": {
          const name = peek(1).text;
          if (is(peek(2), "extends"))
            fail(token, "a class that extends another");
          if (!scope() || scope().kind !== "module")
            fail(token, "a class outside a module");
          scope().names.push(name);
          out.push(`class ${name}`);
          pending = { kind: "class" };
          i += 2;
          continue;
        }
        case "function": {
          const name = peek(1).text;
          pending = { kind: "function" };
          if (scope()?.kind === "class") {
            out.push(name === "initialize" ? "constructor" : name);
          } else if (scope()?.kind === "module") {
            scope().names.push(name);
            out.push(`function ${name}`);
          } else {
            fail(token, "a function outside a module or class");
          }
          i += 2;
          continue;
        }
        case "const":
          if (scope()?.kind === "module") scope().names.push(peek(1).text);
          out.push("const");
          i++;
          continue;
        case "var":
          if (scope()?.kind === "class") {
            // A class field: its name, with any initializer.
          } else if (scope()?.kind === "module") {
            fail(token, "a module-level var, which the check can't export");
          } else {
            out.push("let");
          }
          i++;
          continue;
        case "new":
          if (is(peek(1), "[")) {
            out.push("__newArray(");
            brackets.push(true);
            i += 2;
            continue;
          }
          break;
        case "and":
        case "or":
        case "not":
        case "has":
        case "instanceof":
        case "extends":
          fail(token, `\`${text}\` is outside the subset this check reads`);
      }
      out.push(text);
      i++;
      continue;
    }

    // Punctuation.
    switch (text) {
      case "{":
        scopes.push(typeof pending === "object" ? pending : { kind: "block" });
        pending = "block";
        out.push("{");
        break;
      case "}": {
        const closed = scopes.pop();
        if (!closed) fail(token, "unbalanced }");
        if (closed.kind === "module") {
          out.push(`return { ${closed.names.join(", ")} }; })();`);
        } else {
          out.push("}");
        }
        break;
      }
      case "[":
        brackets.push(false);
        out.push("[");
        break;
      case "]":
        out.push(brackets.pop() ? ")" : "]");
        break;
      case "(":
        if (is(peek(1), ":")) fail(token, "annotations like (:test)");
        out.push("(");
        break;
      default:
        out.push(text);
    }
    i++;
  }
  if (scopes.length) fail(undefined, "unclosed {");
  return out.join(" ");
}

// MARK: - The Toybox.Lang methods the port calls

const INT32 = [-(2n ** 31n), 2n ** 31n - 1n];
const asNumber = (value) => {
  if (value < INT32[0] || value > INT32[1])
    throw new RangeError(`${value} overflows a 32-bit Number`);
  return value;
};

function installLang() {
  const define = (proto, name, fn) =>
    Object.defineProperty(proto, name, { value: fn, configurable: true });
  const truncate = (x) => {
    if (!Number.isFinite(x)) throw new RangeError(`toLong() of ${x}`);
    return BigInt(Math.trunc(x));
  };
  define(Number.prototype, "toLong", function () {
    return truncate(+this);
  });
  define(Number.prototype, "toNumber", function () {
    return asNumber(truncate(+this));
  });
  define(Number.prototype, "toDouble", function () {
    return +this;
  });
  define(BigInt.prototype, "toLong", function () {
    return this.valueOf();
  });
  define(BigInt.prototype, "toNumber", function () {
    return asNumber(this.valueOf());
  });
  define(BigInt.prototype, "toDouble", function () {
    return Number(this.valueOf());
  });
  define(BigInt.prototype, "format", function (format) {
    const match = /^%(0?)(\d*)d$/.exec(format);
    if (!match) throw new Error(`unsupported format ${format}`);
    const [, zero, width] = match;
    const value = this.valueOf();
    const digits = (value < 0n ? -value : value).toString();
    const padded = digits.padStart(
      Math.max(0, Number(width || 0) - (value < 0n ? 1 : 0)),
      zero ? "0" : " ",
    );
    return value < 0n ? `-${padded}` : padded;
  });
  define(Array.prototype, "size", function () {
    return BigInt(this.length);
  });
  define(Array.prototype, "add", function (item) {
    this.push(item);
    return this;
  });
  globalThis.__newArray = (size) => new Array(Number(size)).fill(null);
}

/** Each file runs as its own script under its own name, so a stack trace
    reads source/HorizonTime.mc:120. Their top-level consts share one scope. */
function loadPort() {
  installLang();
  for (const path of SOURCES) {
    const file = path.replace("../", "");
    vm.runInThisContext(translate(readFileSync(here(path), "utf8"), file), {
      filename: file,
    });
  }
  return vm.runInThisContext("({ SunCalc, HorizonTime, Sky, CloudDrift })");
}

// MARK: - Horizon Time's fixtures

/** Returns the failures, and a line saying what was checked. */
function checkHorizonTime({ SunCalc, HorizonTime }) {
  const fixtures = JSON.parse(readFileSync(FIXTURES, "utf8"));
  const places = new Map(fixtures.places.map((p) => [p.name, p]));
  const failures = [];
  const fail = (what, message) => failures.push(`${what}: ${message}`);

  const close = (got, want) =>
    got === null || want === null
      ? got === want
      : (got > BigInt(want) ? got - BigInt(want) : BigInt(want) - got) <=
        TOLERANCE_MS;

  for (const c of fixtures.sunTimes) {
    const place = places.get(c.place);
    const [sunrise, sunset] = SunCalc.crossings(
      BigInt(c.at),
      place.latitude,
      place.longitude,
    );
    if (!close(sunrise, c.sunrise) || !close(sunset, c.sunset))
      fail(
        "sun times",
        `${c.place} at ${c.at}: got ${sunrise}, ${sunset}; want ${c.sunrise}, ${c.sunset}`,
      );
  }

  const describe = (r) =>
    r &&
    `${r.display} ${r.label} (seconds ${r.seconds}, crossing ${r.crossing}, changesAt ${r.changesAt})`;
  const matches = (got, want) =>
    got === null || want === null
      ? got === want
      : got.label === want.label &&
        got.seconds === BigInt(want.seconds) &&
        got.display === want.display &&
        close(got.crossing, want.crossing) &&
        close(got.changesAt, want.changesAt);

  // Each case twice: on a clock that has seen the place's earlier cases, as
  // a watch's does, and on a fresh one, so the per-day cache can't make an
  // answer depend on what was asked before it.
  const clocks = new Map();
  for (const c of fixtures.readings) {
    const place = places.get(c.place);
    if (!clocks.has(c.place))
      clocks.set(
        c.place,
        new HorizonTime.Clock(place.latitude, place.longitude),
      );
    const at = BigInt(c.at);
    for (const [kind, clock] of [
      ["shared clock", clocks.get(c.place)],
      ["fresh clock", new HorizonTime.Clock(place.latitude, place.longitude)],
    ]) {
      const reading = clock.reading(at);
      const flipside = clock.flipside(at);
      if (!matches(reading, c.reading))
        fail(
          `readings, ${kind}`,
          `${c.place} at ${c.at}: got ${describe(reading)}; want ${describe(c.reading && { ...c.reading })}`,
        );
      if (!matches(flipside, c.flipside))
        fail(
          `flipsides, ${kind}`,
          `${c.place} at ${c.at}: got ${describe(flipside)}; want ${describe(c.flipside && { ...c.flipside })}`,
        );
    }
  }

  // The two ties the specification settles, which the fixtures, taken half a
  // second clear of every whole second, never land on: the moment of a
  // crossing reads 0:00 past it, and the moment both crossings are equally
  // far reads as elapsed, switching a millisecond later. Taken at each
  // cycle's own crossings, against the specification's rules rather than its
  // output.
  let edges = 0;
  for (const c of fixtures.sunCycles) {
    if (!c.cycle) continue;
    const place = places.get(c.place);
    const clock = new HorizonTime.Clock(place.latitude, place.longitude);
    const { sunrise, sunset, nextSunrise } = c.cycle;
    const expect = (at, label, display, flipLabel) => {
      edges++;
      const reading = clock.reading(at);
      const flipside = clock.flipside(at);
      const ok =
        reading?.label === label &&
        (display === undefined || reading.display === display) &&
        flipside?.label === flipLabel;
      if (!ok)
        fail(
          "ties",
          `${c.place} ${c.date} at ${at}: got ${describe(reading)} beside ${describe(flipside)}; want ${display ?? "…"} ${label} beside ${flipLabel}`,
        );
    };
    for (const [start, end, elapsed, countdown] of [
      [sunrise, sunset, "pastrise", "tilset"],
      [sunset, nextSunrise, "pastset", "tilrise"],
    ]) {
      const [p, n] = [BigInt(start), BigInt(end)];
      expect(p, elapsed, "0:00", countdown);
      // Math.floor((p + n) / 2), the last millisecond still nearer p.
      const midpoint = (p + n) / 2n;
      expect(midpoint, elapsed, undefined, countdown);
      expect(midpoint + 1n, countdown, undefined, elapsed);

      // Half a second before the midpoint, both halves change at the switch
      // unless a minute of their own ticks over first: the reading's minute
      // counts from p, the flipside's down to n, floored as `seconds` is.
      edges++;
      const at = midpoint - 500n;
      const switchAt = midpoint + 1n;
      const min = (x, y) => (x < y ? x : y);
      const readingTick = p + ((at - p) / 60000n + 1n) * 60000n;
      const flipsideTick = at + ((n - at) % 60000n) + 1n;
      const reading = clock.reading(at);
      const flipside = clock.flipside(at);
      if (
        reading?.changesAt !== min(readingTick, switchAt) ||
        flipside?.changesAt !== min(flipsideTick, switchAt)
      )
        fail(
          "ties",
          `${c.place} ${c.date} at ${at}: got changes at ${reading?.changesAt} and ${flipside?.changesAt}; want ${min(readingTick, switchAt)} and ${min(flipsideTick, switchAt)}`,
        );
    }
  }

  // Guards against the fixtures loading but holding nothing to compare.
  const labels = new Set(
    fixtures.readings.flatMap((c) =>
      [c.reading?.label, c.flipside?.label].filter(Boolean),
    ),
  );
  if (labels.size !== 4) fail("coverage", `labels seen: ${[...labels]}`);
  if (!fixtures.sunTimes.some((c) => c.sunrise === null))
    fail("coverage", "no sun times without a sunrise");

  return {
    failures,
    total: fixtures.sunTimes.length + fixtures.readings.length * 4 + edges,
    summary:
      `fixtures/horizon-time.json: ${fixtures.sunTimes.length} sun times, ` +
      `and ${fixtures.readings.length} readings with their flipsides on ` +
      `shared and fresh clocks, and ${edges} instants on a crossing or ` +
      `around a phase's midpoint`,
  };
}

// MARK: - The sky's fixtures

/** Returns the failures, and a line saying what was checked. */
function checkSky({ SunCalc, Sky }) {
  const fixtures = JSON.parse(readFileSync(SKY_FIXTURES, "utf8"));
  const places = new Map(fixtures.places.map((p) => [p.name, p]));
  const failures = [];
  const fail = (what, message) => failures.push(`${what}: ${message}`);

  const hex = (color) => `#${Number(color).toString(16).padStart(6, "0")}`;
  const channels = (color) => {
    const value =
      typeof color === "string" ? parseInt(color.slice(1), 16) : Number(color);
    return [value >> 16, (value >> 8) & 0xff, value & 0xff];
  };
  const colorClose = (got, want) =>
    channels(got).every(
      (c, i) => Math.abs(c - channels(want)[i]) <= SKY_CHANNEL_STEPS,
    );
  const near = (got, want, tolerance) => Math.abs(got - want) <= tolerance;
  const ulpsNear = (got, want) =>
    Math.abs(got - want) <=
    SKY_ULP_TOLERANCE * Math.max(1, Math.abs(got), Math.abs(want));
  // An azimuth an ulp either side of north reads as 0° or 360°.
  const azimuthNear = (got, want) =>
    ulpsNear(got, want) || ulpsNear(Math.abs(got - want), 360);

  if (Number(Sky.GLOW_STOPS) !== fixtures.glowStops)
    fail("glow", `${Sky.GLOW_STOPS} stops; want ${fixtures.glowStops}`);
  if (
    Sky.DRIFT_FROM !== fixtures.driftFrom ||
    Sky.DRIFT_TO !== fixtures.driftTo
  )
    fail(
      "drift",
      `${Sky.DRIFT_FROM} to ${Sky.DRIFT_TO}; want ${fixtures.driftFrom} to ${fixtures.driftTo}`,
    );

  let colorSteps = 0;
  for (const c of fixtures.skies) {
    const place = places.get(c.place);
    const at = BigInt(c.at);
    const what = `${c.place} at ${c.at}`;
    const [altitude, azimuth] = SunCalc.position(
      at,
      place.latitude,
      place.longitude,
    );
    if (
      !ulpsNear(altitude, c.sun.altitude) ||
      !azimuthNear(azimuth, c.sun.azimuth)
    )
      fail(
        "sun",
        `${what}: got ${altitude}°, ${azimuth}°; want ${c.sun.altitude}°, ${c.sun.azimuth}°`,
      );

    const got = Sky.at(
      at,
      place.latitude,
      place.longitude,
      c.focus.x,
      c.focus.y,
    );
    const want = c.sky;
    if ((got.isLight ? "light" : "dark") !== want.scheme)
      fail(
        "scheme",
        `${what}: got ${got.isLight ? "light" : "dark"}; want ${want.scheme}`,
      );
    if (!colorClose(got.color, want.color))
      fail("colour", `${what}: got ${hex(got.color)}; want ${want.color}`);
    if (hex(got.color) !== want.color) colorSteps++;
    want.glow.forEach((stop, i) => {
      if (!colorClose(got.glow[i], stop))
        fail(
          "glow",
          `${what}, stop ${i}: got ${hex(got.glow[i])}; want ${stop}`,
        );
      if (hex(got.glow[i]) !== stop) colorSteps++;
    });
    if (
      !ulpsNear(got.glowX, want.glowCentre.x) ||
      !ulpsNear(got.glowY, want.glowCentre.y) ||
      !near(got.glowReach, want.glowCentre.reach, SKY_AMOUNT_TOLERANCE)
    )
      fail(
        "glow centre",
        `${what}: got ${got.glowX}, ${got.glowY}, ${got.glowReach}; want ${JSON.stringify(want.glowCentre)}`,
      );
    if (
      !near(got.clouds, want.clouds, SKY_AMOUNT_TOLERANCE) ||
      !near(got.stars, want.stars, SKY_AMOUNT_TOLERANCE)
    )
      fail(
        "amounts",
        `${what}: got clouds ${got.clouds}, stars ${got.stars}; want ${want.clouds}, ${want.stars}`,
      );
  }

  const stars = Sky.stars(BigInt(fixtures.stars.length));
  fixtures.stars.forEach((want, i) => {
    const got = stars[i];
    const ok =
      ["left", "top", "size", "brightness", "twinkle", "phase"].every((key) =>
        near(got[key], want[key], STAR_TOLERANCE),
      ) &&
      got.sparkle === want.sparkle &&
      hex(got.tint) === want.tint;
    if (!ok)
      fail(
        "stars",
        `star ${i}: got ${JSON.stringify({ ...got, tint: hex(got.tint) })}; want ${JSON.stringify(want)}`,
      );
  });

  const clouds = Sky.clouds();
  if (clouds.length !== fixtures.clouds.length)
    fail("clouds", `${clouds.length} clouds; want ${fixtures.clouds.length}`);
  fixtures.clouds.forEach((want, i) => {
    const got = clouds[i];
    if (!got) return;
    const ok =
      got.image === want.image &&
      got.top === want.top &&
      got.width === want.width &&
      Number(got.head) === want.head &&
      got.opacity === want.opacity &&
      Number(got.duration) === want.duration &&
      got.left(0n) === want.start;
    if (!ok)
      fail(
        "clouds",
        `cloud ${i}: got ${got.image} at ${got.top}% top, ${got.width}% wide, head ${got.head}, opacity ${got.opacity}, ${got.duration} s, starting at ${got.left(0n)}%; want ${JSON.stringify(want)}`,
      );
  });

  // Guards against the fixtures loading but holding nothing to compare.
  const schemes = new Set(fixtures.skies.map((c) => c.sky.scheme));
  if (schemes.size !== 2) fail("coverage", `schemes seen: ${[...schemes]}`);
  if (!fixtures.stars.some((s) => s.sparkle))
    fail("coverage", "no sparkling stars");

  return {
    failures,
    total:
      fixtures.skies.length * 5 +
      fixtures.stars.length +
      fixtures.clouds.length,
    summary:
      `fixtures/sky.json: ${fixtures.skies.length} skies with the sun's ` +
      `place behind each, ${fixtures.stars.length} stars and ` +
      `${fixtures.clouds.length} clouds (${colorSteps} colours a step of 255 ` +
      `off, from Toybox's lack of tanh and hypot)`,
  };
}

// MARK: - The face's clouds

/** Each cloud image's outline, read from the generated CloudShapes.mc: [x, y]
    pairs, as fractions of the image's width. */
function cloudOutlines() {
  const source = readFileSync(CLOUD_SHAPES, "utf8");
  const outlines = new Map();
  for (const [, n, body] of source.matchAll(
    /const CLOUD_(\d+)_OUTLINE = \[([\s\S]*?)\] as /g,
  ))
    outlines.set(
      `cloud-${n}`,
      [...body.matchAll(/\[([\d.]+), ([\d.]+)\]/g)].map(([, x, y]) => [
        Number(x),
        Number(y),
      ]),
    );
  return outlines;
}

/** Whether (x, y) is inside `points`, by the ray-crossing rule SkyPainter's
    isCovered uses. */
function insidePolygon(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < xi + ((y - yi) * (xj - xi)) / (yj - yi))
      inside = !inside;
  }
  return inside;
}

/** Holds the face's clouds to their promise. The rows each pass takes come
    from a hash, so rather than sampling the clock, it takes, for each cloud,
    the seconds into a pass when it's in view whatever row the pass takes,
    and counts those through the cycle, which every pass repeats. Then it
    runs the clock itself through a few cycles as the face does, to be sure
    the face draws what was counted. */
function checkDrift({ CloudDrift }, SCREEN) {
  const RING = Math.max(4, Math.floor(SCREEN / 40));
  const failures = [];
  const fail = (what, message) =>
    failures.push(`${what}, on a ${SCREEN}-pixel screen: ${message}`);
  const outlines = cloudOutlines();
  const tracks = CloudDrift.tracks();
  const cycle = Number(CloudDrift.CYCLE);
  const centre = SCREEN / 2;

  for (const [image, points] of outlines) {
    const tallest = Math.max(...points.map(([, y]) => y));
    if (tallest > CloudDrift.HEIGHT)
      fail(
        "height",
        `${image} is ${tallest} of its width tall; HEIGHT is ${CloudDrift.HEIGHT}`,
      );
  }

  // Each cloud's pixels, as the painter lays its outline out, from its
  // top-left corner.
  const pixels = tracks.map(({ cloud }) => {
    const width = (cloud.width / 100) * SCREEN;
    const points = outlines
      .get(cloud.image)
      .map(([x, y]) => [x * width, y * width]);
    const cells = [];
    for (let y = 0.5; y < width; y++)
      for (let x = 0.5; x < width; x++)
        if (insidePolygon(points, x, y)) cells.push([x, y]);
    return cells;
  });
  // How much of a cloud is inside a circle of `radius` about the screen's
  // middle, its left edge and top at `left` and `top`, percentages.
  const share = (t, left, top, radius) => {
    const x0 = (left / 100) * SCREEN - centre;
    const y0 = (top / 100) * SCREEN - centre;
    let n = 0;
    for (const [x, y] of pixels[t])
      if ((x0 + x) ** 2 + (y0 + y) ** 2 <= radius * radius) n++;
    return n / pixels[t].length;
  };
  const inView = (t, left, top) =>
    left !== CloudDrift.OFF && share(t, left, top, centre - RING) >= IN_VIEW;

  // The seconds into a pass each cloud is in view, whatever its row.
  const windows = tracks.map((track, t) => {
    const period = Number(track.period);
    if (cycle % Number(track.passes) !== 0)
      fail(
        "passes",
        `cloud ${t}: ${track.passes} passes don't divide ${cycle} s`,
      );
    if (track.offset < 0n || track.offset >= track.period)
      fail(
        "offset",
        `cloud ${t}: offset ${track.offset} is outside its ${period} s period`,
      );
    let seen = null;
    for (const row of track.rows) {
      const lefts = Array.from({ length: period }, (_, s) =>
        track.left(row, BigInt(s)),
      );
      // Out of sight as it starts, and over before the next pass starts, so
      // a new pass's new row never shows a cloud jumping.
      if (share(t, lefts[0], row, centre) > 0)
        fail("entry", `cloud ${t} at ${row}% starts in sight`);
      if (lefts[period - 1] !== CloudDrift.OFF)
        fail("exit", `cloud ${t} at ${row}% outlasts its ${period} s period`);
      const here = new Set(
        lefts.flatMap((left, s) => (inView(t, left, row) ? [s] : [])),
      );
      seen = seen ? new Set([...seen].filter((s) => here.has(s))) : here;
    }
    const seconds = [...seen].sort((a, b) => a - b);
    const [from, to] = [seconds[0], seconds.at(-1)];
    if (!seconds.length || to - from + 1 !== seconds.length)
      fail(
        "window",
        `cloud ${t} isn't in view for one unbroken stretch of its pass`,
      );
    return { from, to };
  });

  // Every second of the cycle, with each window cut by `slack` at both ends.
  const fewest = (slack) => {
    let least = Infinity;
    for (let s = 0; s < cycle; s++) {
      let count = 0;
      tracks.forEach((track, t) => {
        const into = Number(track.into(BigInt(s)));
        if (into >= windows[t].from + slack && into <= windows[t].to - slack)
          count++;
      });
      least = Math.min(least, count);
    }
    return least;
  };
  if (fewest(0) < MIN_IN_VIEW)
    fail(
      "in view",
      `as few as ${fewest(0)} clouds in view; want ${MIN_IN_VIEW}`,
    );
  let slack = 0;
  while (fewest(slack + 1) >= MIN_IN_VIEW) slack++;
  if (slack < MIN_SLACK)
    fail(
      "slack",
      `${MIN_IN_VIEW} clouds in view with ${slack} s to spare; want ${MIN_SLACK} s`,
    );

  // Every row is taken, so the hash spreads the passes.
  tracks.forEach((track, t) => {
    const taken = new Set(
      Array.from({ length: 1000 }, (_, k) => track.top(BigInt(k) + 2700000n)),
    );
    if (taken.size !== track.rows.length)
      fail(
        "rows",
        `cloud ${t} takes ${taken.size} of its ${track.rows.length} rows`,
      );
  });

  // The clock, as the face runs it, through a few cycles from a few days.
  const starts = [1773964800n, 1790000000n, 1800000003n];
  let seconds = 0;
  for (const start of starts)
    for (let s = start; s < start + 3n * CloudDrift.CYCLE; s++) {
      seconds++;
      let count = 0;
      tracks.forEach((track, t) => {
        const top = track.top(track.pass(s));
        if (inView(t, track.left(top, track.into(s)), top)) count++;
      });
      if (count < MIN_IN_VIEW) {
        fail("clock", `${count} clouds in view at ${s}`);
        break;
      }
    }

  return {
    failures,
    total: tracks.length + seconds,
    clouds: tracks.length,
    cycle,
    slack,
  };
}

/** The clouds' promise on every screen the face is made for. */
function checkDrifts(port) {
  const runs = WIDTHS.map((width) => checkDrift(port, width));
  const { clouds, cycle } = runs[0];
  const slack = Math.min(...runs.map((r) => r.slack));
  return {
    failures: runs.flatMap((r) => r.failures),
    total: runs.reduce((sum, r) => sum + r.total, 0),
    summary:
      `the face's ${clouds} clouds keep ${MIN_IN_VIEW} in view ` +
      `through each ${cycle} s cycle on each of its ${WIDTHS.length} screens ` +
      `with at least ${slack} s to spare`,
  };
}

/** The watches manifest.xml builds for are the ones scripts/devices.mjs
    lays the face out for, once each, and each one's screen has the fonts
    scripts/fonts.mjs writes for it, so no watch builds without them. */
function checkDevices() {
  const failures = [];
  const fail = (what, message) => failures.push(`${what}: ${message}`);
  const products = [
    ...readFileSync(MANIFEST, "utf8").matchAll(
      /<iq:product id="([^"]+)"\s*\/>/g,
    ),
  ].map(([, id]) => id);
  const listed = DEVICES.map((d) => d.id);
  for (const id of products)
    if (!listed.includes(id))
      fail(
        "devices",
        `manifest.xml builds for ${id}, which scripts/devices.mjs doesn't list`,
      );
  for (const id of listed)
    if (!products.includes(id))
      fail(
        "devices",
        `scripts/devices.mjs lists ${id}, which manifest.xml doesn't build for`,
      );
  for (const ids of [products, listed])
    for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i)))
      fail("devices", `${id} is listed twice`);
  for (const width of WIDTHS) {
    const fonts = here(`../${resourcesFor(width)}/fonts/fonts.xml`);
    if (!existsSync(fonts))
      fail("fonts", `no ${resourcesFor(width)}/fonts/; run pnpm garmin-fonts`);
  }
  return {
    failures,
    total: products.length + WIDTHS.length,
    summary: `its ${products.length} watches, on ${WIDTHS.length} screens, each with its fonts`,
  };
}

function check() {
  const port = loadPort();
  const results = [
    checkHorizonTime(port),
    checkSky(port),
    checkDrifts(port),
    checkDevices(),
  ];
  const failures = results.flatMap((r) => r.failures);
  if (failures.length) {
    const total = results.reduce((sum, r) => sum + r.total, 0);
    console.error(
      `${failures.length} of ${total} checks fail. First:\n` +
        failures
          .slice(0, 10)
          .map((f) => `  ${f}`)
          .join("\n"),
    );
    process.exit(1);
  }
  console.log(
    `The watch face's port matches ${results.map((r) => r.summary).join("; and ")}.`,
  );
}

try {
  check();
} catch (error) {
  if (error instanceof PortError) {
    console.error(`The check can't read the port: ${error.message}`);
  } else if (error instanceof TypeError || error instanceof RangeError) {
    // A BigInt meeting a number, most often: an integer used as a Double
    // without toDouble(), which Monkey C would quietly promote.
    const where = /\((source\/[^)]+)\)/.exec(error.stack)?.[1];
    console.error(
      `The port broke a numeric rule at ${where ?? "an unknown line"}: ${error.message}`,
    );
  } else {
    throw error;
  }
  process.exit(1);
}
