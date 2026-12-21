// Trusted, no-store room-photo download proxy.
//
// Every request is authorized at origin against current eligibility (blocks,
// suspension, deletion, consent and listing state) before any byte is read,
// and every response forbids shared and private caching. This replaces direct
// authenticated Storage downloads, whose CDN responses could outlive a block.
// Bytes already delivered to a device still cannot be recalled.

export const PHOTO_DOWNLOAD_LIMIT_BYTES = 5_000_000;

export type DownloadAuthorization = "allowed" | "denied" | "unauthenticated";

export type StoredPhoto = { bytes: Uint8Array };

export type PhotoDownloadDependencies = {
  allowedOrigins: ReadonlySet<string>;
  /** Asks the database, as the caller, whether the caller may read `path` now. */
  authorize(token: string, path: string): Promise<DownloadAuthorization>;
  /** Reads with the server-only credential. Resolves null for a missing object. */
  download(path: string): Promise<StoredPhoto | null>;
};

// Trusted uploads write `<owner>/<uuid>.jpg`. The legacy direct-upload policy
// also allowed png and webp names, so those remain readable.
const photoPath =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9-]{1,128}\.(?:jpg|png|webp)$/;

export const isPhotoPath = (value: string) => photoPath.test(value);

/** Identifies the image from its bytes; the stored metadata is not trusted. */
export function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8)
    return bytes[2] === 0xff ? "image/jpeg" : null;
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      (byte, index) => bytes[index] === byte,
    )
  )
    return "image/png";
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.subarray(start, end));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
    return "image/webp";
  return null;
}

const noStore = {
  "cache-control": "private, no-store, max-age=0",
  pragma: "no-cache",
  expires: "0",
  vary: "Origin, Authorization",
  "x-content-type-options": "nosniff",
};

const headersFor = (origin: string | null, allowed: boolean) => {
  const headers: Record<string, string> = { ...noStore };
  if (origin && allowed) headers["access-control-allow-origin"] = origin;
  return headers;
};

const json = (
  status: number,
  error: string,
  origin: string | null,
  allowed: boolean,
) =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: {
      ...headersFor(origin, allowed),
      "content-type": "application/json; charset=utf-8",
    },
  });

export const createPhotoDownloadHandler =
  (dependencies: PhotoDownloadDependencies) =>
  async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const originAllowed =
      origin === null || dependencies.allowedOrigins.has(origin);

    if (request.method === "OPTIONS") {
      if (!origin || !originAllowed)
        return json(403, "Origin not allowed", origin, false);
      return new Response(null, {
        status: 204,
        headers: {
          ...headersFor(origin, true),
          "access-control-allow-headers":
            "apikey, authorization, cache-control, pragma",
          "access-control-allow-methods": "GET, OPTIONS",
        },
      });
    }
    if (!originAllowed) return json(403, "Origin not allowed", origin, false);
    if (request.method !== "GET")
      return json(405, "Method not allowed", origin, originAllowed);

    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([^\s]+)$/)?.[1];
    if (!token)
      return json(401, "Authentication required", origin, originAllowed);

    const path = new URL(request.url).searchParams.get("path") ?? "";
    // Unknown, unauthorized and missing objects share one response, so the
    // proxy never confirms that someone else's photo exists.
    const unavailable = () =>
      json(404, "Photo unavailable", origin, originAllowed);
    if (!isPhotoPath(path)) return unavailable();

    let access: DownloadAuthorization;
    try {
      access = await dependencies.authorize(token, path);
    } catch {
      return json(503, "Photo service is unavailable", origin, originAllowed);
    }
    if (access === "unauthenticated")
      return json(401, "Authentication required", origin, originAllowed);
    if (access !== "allowed") return unavailable();

    let stored: StoredPhoto | null;
    try {
      stored = await dependencies.download(path);
    } catch {
      return json(503, "Photo service is unavailable", origin, originAllowed);
    }
    if (!stored) return unavailable();
    const type = sniffImageType(stored.bytes);
    if (!type || stored.bytes.length > PHOTO_DOWNLOAD_LIMIT_BYTES)
      return json(502, "Photo unavailable", origin, originAllowed);

    // Copy into a plain ArrayBuffer-backed view so the body type is exact.
    const body = new Uint8Array(stored.bytes);
    return new Response(body, {
      status: 200,
      headers: {
        ...headersFor(origin, originAllowed),
        "content-type": type,
        "content-length": String(stored.bytes.length),
      },
    });
  };
