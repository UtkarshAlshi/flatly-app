import assert from "node:assert/strict";
import test from "node:test";

import { operatorFor, parseModerationCommand } from "../scripts/moderate";

const id = "32851C63-8A77-4636-B3A0-830D0B4F2E23";

test("moderation commands parse only well-formed operator actions", () => {
  assert.deepEqual(parseModerationCommand(["queue"]), { kind: "queue" });
  assert.deepEqual(parseModerationCommand(["review", id, "suspend"]), {
    kind: "review",
    report: id.toLowerCase(),
    decision: "suspend",
  });
  assert.deepEqual(parseModerationCommand(["reinstate", id]), {
    kind: "reinstate",
    account: id.toLowerCase(),
  });
  assert.deepEqual(parseModerationCommand(["history", id]), {
    kind: "history",
    account: id.toLowerCase(),
  });
  for (const bad of [
    [],
    ["queue", "extra"],
    ["review", id],
    ["review", id, "delete"],
    ["review", "not-a-uuid", "dismiss"],
    ["reinstate"],
    ["reinstate", id, "now"],
    ["purge", id],
  ])
    assert.throws(() => parseModerationCommand(bad), /Usage/, bad.join(" "));
});

test("every moderation decision names its operator", () => {
  const review = parseModerationCommand(["review", id, "dismiss"]);
  assert.equal(operatorFor(review, " ops-1 "), "ops-1");
  for (const missing of [undefined, "", "   "])
    assert.throws(() => operatorFor(review, missing), /FLATLY_OPERATOR/);
  assert.throws(
    () => operatorFor(parseModerationCommand(["reinstate", id]), undefined),
    /FLATLY_OPERATOR/,
  );
  assert.equal(operatorFor({ kind: "queue" }, undefined), null);
  assert.equal(
    operatorFor(parseModerationCommand(["history", id]), undefined),
    null,
  );
});
