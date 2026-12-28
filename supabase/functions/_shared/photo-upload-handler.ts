import {
  createOwnedPhotoPath,
  InvalidPhotoError,
  PHOTO_INPUT_LIMIT_BYTES,
  validateAndNormalizeJpeg,
  type JpegCodec,
} from "./photo-validation.ts";

export type UploadAuthorization =
  { allowed: true; userId: string } | { allowed: false; status: 401 | 403 };

export type PhotoUploadDependencies = {
  allowedOrigins: ReadonlySet<string>;
  codec: JpegCodec;
  authorize(token: string): Promise<UploadAuthorization>;
  /**
   * Atomically reserves `path` against the owner's 24-object quota. Resolves
   * false when the quota is full. Implemented by the service-role-only
   * `reserve_room_photo` RPC, which serializes reservations per owner.
   */
  reservePhoto(owner: string, path: string): Promise<boolean>;
  /**
   * Deletes the owner's photos that no listing has used for a day, so replaced
   * photos do not fill the quota for good.
   */
  reclaimPhotos(owner: string): Promise<void>;
  /** Drops a reservation. Best-effort: unreleased ones expire server-side. */
  releasePhoto(path: string): Promise<void>;
  upload(path: string, bytes: Uint8Array): Promise<void>;
  randomUUID(): string;
};

const corsHeaders = (origin: string | null, allowed: boolean) => {
  const headers: Record<string, string> = {
    "cache-control": "private, no-store",
    vary: "Origin",
  };
  if (origin && allowed) headers["access-control-allow-origin"] = origin;
  return headers;
};

const json = (
  status: number,
  body: Record<string, unknown>,
  origin: string | null,
  originAllowed: boolean,
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin, originAllowed),
      "content-type": "application/json; charset=utf-8",
    },
  });

export const readLimitedBody = async (
  request: Request,
): Promise<Uint8Array> => {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (
      !Number.isSafeInteger(declaredLength) ||
      declaredLength < 0 ||
      declaredLength > PHOTO_INPUT_LIMIT_BYTES
    ) {
      throw new InvalidPhotoError("Photo exceeds the upload limit");
    }
  }
  if (!request.body) throw new InvalidPhotoError("Photo body is required");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > PHOTO_INPUT_LIMIT_BYTES) {
        await reader.cancel();
        throw new InvalidPhotoError("Photo exceeds the upload limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
};

export const createPhotoUploadHandler =
  (dependencies: PhotoUploadDependencies) =>
  async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    const originAllowed =
      origin === null || dependencies.allowedOrigins.has(origin);

    if (request.method === "OPTIONS") {
      if (!origin || !originAllowed) {
        return json(403, { error: "Origin not allowed" }, origin, false);
      }
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders(origin, true),
          "access-control-allow-headers": "apikey, authorization, content-type",
          "access-control-allow-methods": "POST, OPTIONS",
        },
      });
    }
    if (!originAllowed) {
      return json(403, { error: "Origin not allowed" }, origin, false);
    }
    if (request.method !== "POST") {
      return json(405, { error: "Method not allowed" }, origin, originAllowed);
    }
    if (
      request.headers.get("content-type")?.split(";", 1)[0] !== "image/jpeg"
    ) {
      return json(
        415,
        { error: "Only JPEG photos are supported" },
        origin,
        originAllowed,
      );
    }

    const authorization = request.headers.get("authorization");
    const token = authorization?.match(/^Bearer ([^\s]+)$/)?.[1];
    if (!token) {
      return json(
        401,
        { error: "Authentication required" },
        origin,
        originAllowed,
      );
    }

    let actor: UploadAuthorization;
    try {
      actor = await dependencies.authorize(token);
    } catch {
      return json(
        503,
        { error: "Photo service is unavailable" },
        origin,
        originAllowed,
      );
    }
    if (!actor.allowed) {
      return json(
        actor.status,
        {
          error:
            actor.status === 401
              ? "Authentication required"
              : "A complete active Host profile is required",
        },
        origin,
        originAllowed,
      );
    }

    // Reserve the exact object path before reading the body, so concurrent
    // uploads cannot all pass a quota check and then exceed the limit.
    const path = createOwnedPhotoPath(actor.userId, dependencies.randomUUID());
    try {
      let reserved = await dependencies.reservePhoto(actor.userId, path);
      if (!reserved) {
        await dependencies.reclaimPhotos(actor.userId).catch(() => undefined);
        reserved = await dependencies.reservePhoto(actor.userId, path);
      }
      if (!reserved) {
        return json(
          409,
          { error: "Photo limit reached" },
          origin,
          originAllowed,
        );
      }
    } catch {
      return json(
        503,
        { error: "Photo service is unavailable" },
        origin,
        originAllowed,
      );
    }
    const release = () =>
      dependencies.releasePhoto(path).catch(() => undefined);

    let normalized: ReturnType<typeof validateAndNormalizeJpeg>;
    try {
      normalized = validateAndNormalizeJpeg(
        await readLimitedBody(request),
        dependencies.codec,
      );
    } catch (error) {
      await release();
      return json(
        400,
        {
          error:
            error instanceof InvalidPhotoError
              ? error.message
              : "Invalid photo",
        },
        origin,
        originAllowed,
      );
    }

    try {
      await dependencies.upload(path, normalized.bytes);
    } catch {
      await release();
      return json(503, { error: "Photo upload failed" }, origin, originAllowed);
    }
    // The stored object now occupies the slot itself.
    await release();

    return json(
      201,
      { path, width: normalized.width, height: normalized.height },
      origin,
      originAllowed,
    );
  };
