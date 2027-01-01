import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findClockText, resolveHours } from "../src/chip-times.ts";

const at = (text: string) => {
  const found = findClockText(text);
  return found && text.slice(found.index, found.index + found.length);
};

describe("findClockText", () => {
  it("finds Calendar's ranges, as it writes them in each clock", () => {
    assert.equal(at("1:15 – 3:15pm"), "1:15 – 3:15pm");
    assert.equal(at("Tea, 11am – 12:30pm"), "11am – 12:30pm");
    assert.equal(at("13:15 – 15:15"), "13:15 – 15:15");
    assert.equal(at("9 a.m. – 10 a.m."), "9 a.m. – 10 a.m.");
  });

  it("finds a lone start, as a short event shows", () => {
    assert.equal(at("Standup, 9:30am"), "9:30am");
    assert.deepEqual(findClockText("Standup, 9:30am")!.times, [
      { hour: 9, minute: 30, meridiem: "am" },
    ]);
  });

  it("takes no bare number for a time", () => {
    assert.equal(findClockText("Room 3"), null);
    assert.equal(findClockText("(No title)"), null);
    assert.equal(findClockText("25:00"), null);
  });
});

describe("resolveHours", () => {
  /** The start and end of a range of times in `text`. */
  const range = (text: string) => {
    const times = findClockText(text)?.times;
    assert.ok(times?.length === 2, `no range in ${text}`);
    return times;
  };
  const [start, end] = range("1:15 – 3:15pm");

  it("takes the hour nearest where the chip is drawn", () => {
    assert.equal(resolveHours(start, 13.2), 13.25);
    assert.equal(resolveHours(start, 1.3), 1.25);
    assert.equal(resolveHours(end, 15.2), 15.25);
  });

  it("keeps the minutes the text gives, wherever the chip's edge is", () => {
    assert.equal(resolveHours(start, 13.4), 13.25);
  });

  it("reads an end at midnight, and a start the day before", () => {
    const [late, midnight] = range("10pm – 12am");
    assert.equal(resolveHours(midnight, 23.98), 24);
    assert.equal(resolveHours(late, 0), -2);
  });
});
