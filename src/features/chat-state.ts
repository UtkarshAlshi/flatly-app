/**
 * Only an authorization failure (block, suspension, deletion or a revoked
 * connection) makes a conversation unavailable. A dropped connection during
 * polling must keep the loaded history and the composer.
 */
export function conversationRevoked(error: unknown): boolean {
  return (
    error instanceof Error &&
    /^Conversation unavailable\.?$/.test(error.message)
  );
}
