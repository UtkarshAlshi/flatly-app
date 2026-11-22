export function trustedPhotoUploadUrl(baseUrl: string) {
  return baseUrl.replace(/\/$/, "") + "/functions/v1/room-photo-upload";
}

type TrustedPhotoUploadOptions = {
  baseUrl: string;
  publishableKey: string;
  accessToken: string;
  authenticatedUserId: string;
  bytes: ArrayBuffer;
  request?: typeof fetch;
  timeoutMs?: number;
};

export type TrustedPhotoUploadFailure =
  | "unauthenticated"
  | "forbidden"
  | "invalid_image"
  | "too_large"
  | "quota"
  | "unavailable"
  | "timeout"
  | "network"
  | "invalid_response";

export class TrustedPhotoUploadError extends Error {
  constructor(readonly failure: TrustedPhotoUploadFailure) {
    super("Trusted photo upload failed.");
    this.name = "TrustedPhotoUploadError";
  }
}

function responseFailure(status: number): TrustedPhotoUploadFailure {
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 409) return "quota";
  if (status === 413) return "too_large";
  if ([400, 415, 422].includes(status)) return "invalid_image";
  return "unavailable";
}

export async function uploadTrustedPhoto({
  baseUrl,
  publishableKey,
  accessToken,
  authenticatedUserId,
  bytes,
  request = fetch,
  timeoutMs = 60_000,
}: TrustedPhotoUploadOptions): Promise<string> {
  if (!accessToken || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) {
    throw new TrustedPhotoUploadError("unauthenticated");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new TrustedPhotoUploadError("network");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await request(trustedPhotoUploadUrl(baseUrl), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: publishableKey,
        "Content-Type": "image/jpeg",
      },
      body: bytes,
      signal: controller.signal,
    });
  } catch {
    throw new TrustedPhotoUploadError(
      controller.signal.aborted ? "timeout" : "network",
    );
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    throw new TrustedPhotoUploadError(responseFailure(response.status));
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new TrustedPhotoUploadError("invalid_response");
  }
  try {
    return trustedPhotoPath(value, authenticatedUserId);
  } catch {
    throw new TrustedPhotoUploadError("invalid_response");
  }
}

export function trustedPhotoPath(
  value: unknown,
  authenticatedUserId: string,
): string {
  if (!value || typeof value !== "object") {
    throw new Error("The photo service returned an invalid response.");
  }
  const path = (value as { path?: unknown }).path;
  const escapedOwner = authenticatedUserId.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
  if (
    typeof path !== "string" ||
    !new RegExp(
      `^${escapedOwner}/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.jpg$`,
      "i",
    ).test(path)
  ) {
    throw new Error("The photo service returned an invalid ownership path.");
  }
  return path;
}
