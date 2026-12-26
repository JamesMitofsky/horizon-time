// Runs the watch's own C++ port of Horizon Time on this computer against every
// case in fixtures/horizon-time.json. Needs Node and a C++17 compiler (`CXX`,
// or `c++`), not the ESP32 toolchain.
//
// Instants may differ by TOLERANCE_MS, as the Swift port allows: platforms'
// sin and cos differ in their last bits. Labels, seconds and text may not,
// except where that same difference carries a count across a whole second.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TOLERANCE_MS = 2;
const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const lib = join(app, "lib/HorizonTime/src");
const binary = join(app, "build/check-port");

mkdirSync(dirname(binary), { recursive: true });
execFileSync(
  process.env.CXX ?? "c++",
  [
    "-std=c++17",
    "-O1",
    "-ffp-contract=off",
    "-Wall",
    "-Wextra",
    "-Werror",
    `-I${lib}`,
    join(lib, "SunCalc.cpp"),
    join(lib, "HorizonTime.cpp"),
    join(app, "test/port.cpp"),
    "-o",
    binary,
  ],
  { stdio: "inherit" },
);

const fixtures = JSON.parse(
  readFileSync(join(app, "../../fixtures/horizon-time.json"), "utf8"),
);
const places = new Map(fixtures.places.map((p) => [p.name, p]));
const cases = [...fixtures.sunTimes, ...fixtures.readings];
if (!fixtures.sunTimes.length || !fixtures.readings.length)
  throw new Error("The fixtures hold no cases to check.");

const answers = execFileSync(binary, {
  input: cases
    .map(({ place, at }) => {
      const { latitude, longitude } = places.get(place);
      return `${at} ${latitude} ${longitude}\n`;
    })
    .join(""),
  encoding: "utf8",
  maxBuffer: 1 << 26,
})
  .trim()
  .split("\n")
  .map((line) => line.split(/\s+/));
if (answers.length !== cases.length)
  throw new Error(`${cases.length} cases, ${answers.length} answers.`);

const isNear = (actual, expected) =>
  expected === null
    ? actual === "null"
    : actual !== "null" && Math.abs(Number(actual) - expected) <= TOLERANCE_MS;

function isReading(
  [label, seconds, display, crossing, changesAt],
  expected,
  at,
) {
  if (label !== expected.label || !isNear(crossing, expected.crossing))
    return false;
  if (Number(seconds) === expected.seconds)
    return (
      display === expected.display && isNear(changesAt, expected.changesAt)
    );
  // A different second is right only if the crossing's own few milliseconds
  // account for it.
  const distance = Math.abs(at - Number(crossing));
  return (
    Number(crossing) !== expected.crossing &&
    Math.floor(distance / 1000) === Number(seconds) &&
    Math.abs(Number(seconds) - expected.seconds) === 1
  );
}

const failures = cases.filter((expected, i) => {
  const [sunrise, sunset, ...rest] = answers[i];
  if (!("reading" in expected))
    return !(
      isNear(sunrise, expected.sunrise) && isNear(sunset, expected.sunset)
    );
  if (expected.reading === null) return rest[0] !== "null";
  return !(
    isReading(rest.slice(0, 5), expected.reading, expected.at) &&
    isReading(rest.slice(5), expected.flipside, expected.at)
  );
});

for (const failure of failures.slice(0, 5)) {
  console.error("expected", JSON.stringify(failure));
  console.error("     got", answers[cases.indexOf(failure)].join(" "));
}
if (failures.length) {
  console.error(`${failures.length} of ${cases.length} cases failed.`);
  process.exit(1);
}
console.log(`Watchy's port agrees with all ${cases.length} fixtures.`);
