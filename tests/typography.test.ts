import assert from "node:assert/strict";
import { test } from "node:test";
import { headingMetrics } from "../src/ui/typography";

test("headings use more compact metrics on a narrow phone", () => {
  for (const kind of ["hero", "title", "sub"] as const) {
    const narrow = headingMetrics(kind, 320, 1);
    const wide = headingMetrics(kind, 540, 1);
    assert.ok(narrow.fontSize < wide.fontSize);
    assert.ok(narrow.lineHeight < wide.lineHeight);
    assert.ok(narrow.lineHeight > narrow.fontSize);
  }
});

test("the native font multiplier still enlarges compact headings", () => {
  for (const kind of ["hero", "title", "sub"] as const) {
    const standard = headingMetrics(kind, 320, 1);
    const large = headingMetrics(kind, 320, 1.5);
    const largest = headingMetrics(kind, 320, 2);
    assert.ok(largest.fontSize * 2 > large.fontSize * 1.5);
    assert.ok(large.fontSize * 1.5 > standard.fontSize);
    assert.ok(largest.lineHeight * 2 > standard.lineHeight);
  }
});
