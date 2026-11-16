import assert from "node:assert/strict";
import { test } from "node:test";
import { authFailure, rpcFailure } from "../src/data/live-errors";

test("live failures show static feedback without exposing server details", () => {
  const detail = "private_table constraint for person@example.com";
  assert.equal(
    rpcFailure({ code: "42501", message: detail }, 403).message,
    "This action is unavailable.",
  );
  assert.equal(
    rpcFailure({ code: "42501", message: "Conversation unavailable" }, 403)
      .message,
    "Conversation unavailable",
  );
  assert.doesNotMatch(
    rpcFailure({ message: detail }, 0).message,
    /private_table/,
  );
  assert.doesNotMatch(
    authFailure({ message: detail }).message,
    /person@example/,
  );
  assert.match(authFailure({ code: "otp_expired" }, true).message, /expired/);
  assert.match(authFailure({ status: 429 }).message, /Too many requests/);
});
