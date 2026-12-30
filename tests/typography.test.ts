import assert from "node:assert/strict";
import { test } from "node:test";
import { headingMetrics, wordmark } from "../src/ui/typography";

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

test("lines are tall enough for the tails of y and p", () => {
  // Ascent plus descent of Plus Jakarta Sans, from the font file.
  const needed = 1.038 + 0.222;
  assert.ok(wordmark.lineHeight >= wordmark.fontSize * needed);
  for (const kind of ["title", "sub"] as const) {
    for (const width of [280, 320, 390, 540]) {
      for (const scale of [1, 1.3, 2]) {
        const { fontSize, lineHeight } = headingMetrics(kind, width, scale);
        assert.ok(lineHeight >= fontSize * needed);
      }
    }
  }
});
