import assert from "node:assert/strict";
import test from "node:test";
import { visitDay } from "../src/data/visits";

test("a visit day changes at midnight in India", () => {
  assert.equal(visitDay(Date.parse("2026-12-30T18:29:59Z")), "2026-12-30");
  assert.equal(visitDay(Date.parse("2026-12-30T18:30:00Z")), "2026-12-31");
});
