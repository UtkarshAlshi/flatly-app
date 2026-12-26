type ServiceFailure = { code?: string; status?: number; message?: string };

const publicRpcMessages = new Set([
  "Account unavailable",
  "This result is unavailable",
  "Interest unavailable for this result",
  "Request unavailable",
  "This request was already answered",
  "Daily interest limit reached",
  "Conversation unavailable",
  "Enter a message of 1–2,000 characters",
  "Message limit reached. Try again in a minute.",
  "Daily report limit reached",
  "Check your housing details and confirm you are 18 or over",
  "Finish a host profile to publish a room",
  "Check your room details and photos",
]);

export function rpcFailure(error: ServiceFailure, status: number): Error {
  if (
    (error.code === "P0001" || error.code === "42501") &&
    error.message &&
    publicRpcMessages.has(error.message)
  )
    return new Error(error.message);
  if (status === 401) return new Error("Sign in again to continue.");
  if (status === 403) return new Error("This action is unavailable.");
  if (status === 429) return new Error("Too many requests. Try again later.");
  return new Error(
    "Flatly couldn’t complete the request. Check your connection and try again.",
  );
}

export function authFailure(error: ServiceFailure, verifying = false): Error {
  if (error.status === 429)
    return new Error(
      "Too many requests. Wait before asking for another code or trying again.",
    );
  if (verifying && error.code === "otp_expired")
    return new Error(
      "That code is invalid or expired. Request a new code and try again.",
    );
  return new Error(
    verifying
      ? "Couldn’t verify the code. Check it and your connection, then try again."
      : "Couldn’t complete sign-in. Check your connection and try again.",
  );
}

/**
 * `act_on_candidate` and `decide_interest` commit a rejected interest or
 * approval as a recorded attempt and return "unavailable" instead of raising,
 * so the attempt counts toward the daily limit. The client still presents it
 * as the same generic failure.
 */
export function interestOutcome(result: unknown): void {
  if (result === "unavailable")
    throw new Error("Interest unavailable for this result");
}
