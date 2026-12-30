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
  "Flatly isn’t open in that city yet",
  "Finish a host profile to publish a room",
  "Check your room details and photos",
  "Accept the current terms to continue",
  "The terms changed. Read the new version before you continue.",
]);

/** The signed-in account itself is suspended or deleted. */
export class AccountUnavailableError extends Error {}

/** The request never reached the server, so it can work again by itself. */
export class ConnectionError extends Error {}

export function rpcFailure(error: ServiceFailure, status: number): Error {
  if (error.code === "42501" && error.message === "Account unavailable")
    return new AccountUnavailableError(error.message);
  if (
    (error.code === "P0001" || error.code === "42501") &&
    error.message &&
    publicRpcMessages.has(error.message)
  )
    return new Error(error.message);
  if (status === 401) return new Error("Sign in again to continue.");
  if (status === 403) return new Error("This action is unavailable.");
  if (status === 429) return new Error("Too many requests. Try again later.");
  if (status >= 500)
    return new Error("Something went wrong on Flatly’s side. Try again later.");
  const message =
    "Flatly couldn’t complete the request. Check your connection and try again.";
  return status === 0 ? new ConnectionError(message) : new Error(message);
}

/** Failures while asking for or checking a sign-in code. */
export function authFailure(error: ServiceFailure, verifying = false): Error {
  if (error.status === 429)
    return new Error(
      "Too many requests. Wait before asking for another code or trying again.",
    );
  // The server answered, so the connection is not the problem.
  if (error.status && error.status >= 500)
    return new Error(
      verifying
        ? "We couldn’t check the code right now. Try again later."
        : "We couldn’t send a code right now. Try again later.",
    );
  if (error.code === "otp_disabled" || error.code === "user_not_found")
    return new Error(
      "We couldn’t find an account for that email. Check the address or create an account.",
    );
  if (error.code === "signup_disabled")
    return new Error("Flatly isn’t accepting new accounts right now.");
  if (error.code === "email_address_invalid")
    return new Error("Enter a valid email address.");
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
 * Accepting a request that no longer fits both people returns "unavailable"
 * and removes it from the list. A new interest never reports this: the server
 * answers it like any other pending request.
 */
export function interestOutcome(result: unknown): void {
  if (result === "unavailable")
    throw new Error("This request is no longer available.");
}
