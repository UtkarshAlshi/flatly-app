import assert from "node:assert/strict";
import test from "node:test";

import {
  createPhotoUploadHandler,
  type PhotoUploadDependencies,
} from "../supabase/functions/_shared/photo-upload-handler";
import type { DecodedImage } from "../supabase/functions/_shared/photo-validation";

const owner = "32851c63-8a77-4636-b3a0-830d0b4f2e23";
const object = "46d2d269-d5f9-4d3f-a01e-40476b23755a";
const jpeg = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01,
  0x11, 0x00, 0xff, 0xd9,
]);
const decoded: DecodedImage = {
  width: 1,
  height: 1,
  data: new Uint8Array(4),
};

const dependencies = (
  overrides: Partial<PhotoUploadDependencies> = {},
): PhotoUploadDependencies => ({
  allowedOrigins: new Set(["https://flatly.example"]),
  codec: { decode: () => decoded, encode: () => jpeg },
  authorize: async () => ({ allowed: true, userId: owner }),
  reservePhoto: async () => true,
  reclaimPhotos: async () => undefined,
  releasePhoto: async () => undefined,
  upload: async () => undefined,
  randomUUID: () => object,
  ...overrides,
});

const request = (
  init: RequestInit & { origin?: string; body?: BodyInit | null } = {},
) => {
  const headers = new Headers(init.headers);
  if (!headers.has("authorization"))
    headers.set("authorization", "Bearer token");
  if (!headers.has("content-type")) headers.set("content-type", "image/jpeg");
  if (init.origin) headers.set("origin", init.origin);
  return new Request("https://function.example/room-photo-upload", {
    method: "POST",
    body: jpeg,
    ...init,
    headers,
  });
};

test("uploads only to a server-assigned authenticated-owner path", async () => {
  let uploadedPath = "";
  let uploadedBytes: Uint8Array | undefined;
  let authenticatedToken = "";
  const handler = createPhotoUploadHandler(
    dependencies({
      authorize: async (token) => {
        authenticatedToken = token;
        return { allowed: true, userId: owner };
      },
      upload: async (path, bytes) => {
        uploadedPath = path;
        uploadedBytes = bytes;
      },
    }),
  );
  const response = await handler(request());
  assert.equal(response.status, 201);
  assert.equal(authenticatedToken, "token");
  assert.equal(uploadedPath, `${owner}/${object}.jpg`);
  assert.deepEqual(uploadedBytes, jpeg);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const body = await response.json();
  assert.deepEqual(body, { path: uploadedPath, width: 1, height: 1 });
  assert.equal(JSON.stringify(body).includes("token"), false);
});

test("enforces method, media type, authentication and active Host authorization", async () => {
  const handler = createPhotoUploadHandler(dependencies());
  assert.equal(
    (await handler(request({ method: "GET", body: null }))).status,
    405,
  );
  assert.equal(
    (await handler(request({ headers: { "content-type": "image/png" } })))
      .status,
    415,
  );
  assert.equal(
    (await handler(request({ headers: { authorization: "not-a-bearer" } })))
      .status,
    401,
  );
  assert.equal(
    (
      await handler(
        request({ headers: { authorization: "Bearer two tokens" } }),
      )
    ).status,
    401,
  );
  for (const status of [401, 403] as const) {
    const denied = createPhotoUploadHandler(
      dependencies({ authorize: async () => ({ allowed: false, status }) }),
    );
    assert.equal((await denied(request())).status, status);
  }
});

test("permits native calls and only explicitly allowlisted browser preflights", async () => {
  const handler = createPhotoUploadHandler(dependencies());
  assert.equal((await handler(request())).status, 201);

  const allowedPost = await handler(
    request({ origin: "https://flatly.example" }),
  );
  assert.equal(allowedPost.status, 201);
  assert.equal(
    allowedPost.headers.get("access-control-allow-origin"),
    "https://flatly.example",
  );

  const deniedPost = await handler(request({ origin: "https://evil.example" }));
  assert.equal(deniedPost.status, 403);
  assert.equal(deniedPost.headers.get("access-control-allow-origin"), null);

  const allowed = await handler(
    request({
      method: "OPTIONS",
      body: null,
      origin: "https://flatly.example",
    }),
  );
  assert.equal(allowed.status, 204);
  assert.equal(
    allowed.headers.get("access-control-allow-origin"),
    "https://flatly.example",
  );
  assert.match(
    allowed.headers.get("access-control-allow-headers") ?? "",
    /apikey/,
  );

  const denied = await handler(
    request({ method: "OPTIONS", body: null, origin: "https://evil.example" }),
  );
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

test("rejects declared oversized bodies before decoding", async () => {
  let decodedBody = false;
  const handler = createPhotoUploadHandler(
    dependencies({
      codec: {
        decode: () => {
          decodedBody = true;
          return decoded;
        },
        encode: () => jpeg,
      },
    }),
  );
  const response = await handler(
    request({ headers: { "content-length": "5000001" } }),
  );
  assert.equal(response.status, 400);
  assert.equal(decodedBody, false);
});

test("rejects empty and streamed oversized bodies without trusting Content-Length", async () => {
  const handler = createPhotoUploadHandler(dependencies());
  assert.equal((await handler(request({ body: null }))).status, 400);

  const oversized = new Uint8Array(5_000_001);
  const streamed = new Request("https://function.example/room-photo-upload", {
    method: "POST",
    headers: {
      authorization: "Bearer token",
      "content-type": "image/jpeg",
    },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(oversized);
        controller.close();
      },
    }),
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  assert.equal((await handler(streamed)).status, 400);
});

test("fails closed for quota, authorization infrastructure and storage failures", async () => {
  const atQuota = createPhotoUploadHandler(
    dependencies({ reservePhoto: async () => false }),
  );
  assert.equal((await atQuota(request())).status, 409);

  const authorizationDown = createPhotoUploadHandler(
    dependencies({
      authorize: async () => {
        throw new Error("sensitive auth failure");
      },
    }),
  );
  const authResponse = await authorizationDown(request());
  assert.equal(authResponse.status, 503);
  assert.equal((await authResponse.text()).includes("sensitive"), false);

  const listDown = createPhotoUploadHandler(
    dependencies({
      reservePhoto: async () => {
        throw new Error("sensitive reservation failure");
      },
    }),
  );
  assert.equal((await listDown(request())).status, 503);

  const uploadDown = createPhotoUploadHandler(
    dependencies({
      upload: async () => {
        throw new Error("sensitive upload failure");
      },
    }),
  );
  const uploadResponse = await uploadDown(request());
  assert.equal(uploadResponse.status, 503);
  assert.equal((await uploadResponse.text()).includes("sensitive"), false);
});

test("reserves the exact upload path and releases it on every outcome", async () => {
  const events: string[] = [];
  const tracked = (overrides: Partial<PhotoUploadDependencies> = {}) =>
    createPhotoUploadHandler(
      dependencies({
        reservePhoto: async (account, path) => {
          events.push(`reserve ${account} ${path}`);
          return true;
        },
        releasePhoto: async (path) => {
          events.push(`release ${path}`);
        },
        upload: async (path) => {
          events.push(`upload ${path}`);
        },
        ...overrides,
      }),
    );
  const path = `${owner}/${object}.jpg`;

  assert.equal((await tracked()(request())).status, 201);
  assert.deepEqual(events, [
    `reserve ${owner} ${path}`,
    `upload ${path}`,
    `release ${path}`,
  ]);

  events.length = 0;
  assert.equal((await tracked()(request({ body: null }))).status, 400);
  assert.deepEqual(events, [`reserve ${owner} ${path}`, `release ${path}`]);

  events.length = 0;
  const failing = tracked({
    upload: async () => {
      throw new Error("storage down");
    },
  });
  assert.equal((await failing(request())).status, 503);
  assert.deepEqual(events, [`reserve ${owner} ${path}`, `release ${path}`]);

  events.length = 0;
  const releaseDown = tracked({
    releasePhoto: async () => {
      throw new Error("release failure");
    },
  });
  assert.equal(
    (await releaseDown(request())).status,
    201,
    "a failed release never fails a stored upload; the reservation expires",
  );
});

test("a full quota rejects before the body is read or decoded", async () => {
  let decodedBody = false;
  const handler = createPhotoUploadHandler(
    dependencies({
      reservePhoto: async () => false,
      codec: {
        decode: () => {
          decodedBody = true;
          return decoded;
        },
        encode: () => jpeg,
      },
    }),
  );
  assert.equal((await handler(request())).status, 409);
  assert.equal(decodedBody, false);
});

test("a full quota removes the owner's unused photos and tries once more", async () => {
  const events: string[] = [];
  let full = true;
  const handler = (reclaim: () => Promise<void>) =>
    createPhotoUploadHandler(
      dependencies({
        reservePhoto: async () => {
          events.push("reserve");
          return !full;
        },
        reclaimPhotos: async (account) => {
          events.push(`reclaim ${account}`);
          await reclaim();
        },
      }),
    );
  const freed = handler(async () => {
    full = false;
  });
  assert.equal((await freed(request())).status, 201);
  assert.deepEqual(events, ["reserve", `reclaim ${owner}`, "reserve"]);

  full = true;
  events.length = 0;
  const failing = handler(async () => {
    throw new Error("sensitive storage failure");
  });
  const response = await failing(request());
  assert.equal(response.status, 409);
  assert.equal((await response.text()).includes("sensitive"), false);
  assert.equal(events.length, 3);
});
