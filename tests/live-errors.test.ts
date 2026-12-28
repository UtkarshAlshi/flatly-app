import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authFailure,
  ConnectionError,
  rpcFailure,
} from "../src/data/live-errors";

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

test("only an unavailable outcome is shown as a failure", async () => {
  const { interestOutcome } = await import("../src/data/live-errors");
  assert.throws(
    () => interestOutcome("unavailable"),
    /^Error: This request is no longer available\.$/,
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
    /This request is no longer available/,
  );
  for (const decided of ["accepted", "declined"])
    assert.doesNotThrow(() => interestOutcome(decided));
});

test("sign-in explains a missing account and closed sign-ups", () => {
  assert.match(
    authFailure({ code: "otp_disabled", status: 422 }).message,
    /create an account/,
  );
  assert.match(
    authFailure({ code: "signup_disabled", status: 422 }).message,
    /new accounts/,
  );
});

test("a suspended account is distinct from a missing report target", async () => {
  const { AccountUnavailableError } = await import("../src/data/live-errors");
  const failure = (code: string) =>
    rpcFailure({ code, message: "Account unavailable" }, 403);
  assert.ok(failure("42501") instanceof AccountUnavailableError);
  assert.ok(!(failure("P0001") instanceof AccountUnavailableError));
});

test("a server failure is not blamed on the connection", () => {
  const failed = { status: 500, message: "Error sending magic link email" };
  assert.match(authFailure(failed).message, /couldn’t send a code/);
  assert.match(authFailure(failed, true).message, /couldn’t check the code/);
  assert.match(rpcFailure({}, 503).message, /Flatly’s side/);
  // Status 0 means the request never reached the server.
  assert.match(authFailure({ status: 0 }).message, /connection/);
  assert.match(rpcFailure({}, 0).message, /connection/);
  assert.ok(rpcFailure({}, 0) instanceof ConnectionError);
  assert.ok(!(rpcFailure({}, 503) instanceof ConnectionError));
  assert.ok(!(rpcFailure({}, 429) instanceof ConnectionError));
});
