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

test("a rejected interest keeps the same generic failure as before", async () => {
  const { interestOutcome } = await import("../src/data/live-errors");
  assert.throws(
    () => interestOutcome("unavailable"),
    /^Error: Interest unavailable for this result$/,
  );
  for (const accepted of ["sent", "accepted", "pending", null, undefined])
    assert.doesNotThrow(() => interestOutcome(accepted));
});

test("only revoked access closes a conversation, not a network failure", async () => {
  const { conversationRevoked } = await import("../src/features/chat-state");
  // Live RPC denial and the demo adapter's message.
  assert.equal(
    conversationRevoked(
      rpcFailure({ code: "42501", message: "Conversation unavailable" }, 403),
    ),
    true,
  );
  assert.equal(
    conversationRevoked(new Error("Conversation unavailable.")),
    true,
  );
  assert.equal(
    conversationRevoked(rpcFailure({ message: "fetch failed" }, 0)),
    false,
  );
  assert.equal(
    conversationRevoked(new Error("Sign in again to continue.")),
    false,
  );
  assert.equal(conversationRevoked("Conversation unavailable"), false);
});

test("a rejected approval shows the same generic failure", async () => {
  const { interestOutcome } = await import("../src/data/live-errors");
  assert.throws(
    () => interestOutcome("unavailable"),
    /Interest unavailable for this result/,
  );
  for (const decided of ["accepted", "declined"])
    assert.doesNotThrow(() => interestOutcome(decided));
});
