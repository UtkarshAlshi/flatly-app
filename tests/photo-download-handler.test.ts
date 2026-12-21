import assert from "node:assert/strict";
import test from "node:test";

import {
  createPhotoDownloadHandler,
  isPhotoPath,
  sniffImageType,
  type PhotoDownloadDependencies,
} from "../supabase/functions/_shared/photo-download-handler";

const owner = "32851c63-8a77-4636-b3a0-830d0b4f2e23";
const path = `${owner}/46d2d269-d5f9-4d3f-a01e-40476b23755a.jpg`;
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const dependencies = (
  overrides: Partial<PhotoDownloadDependencies> = {},
): PhotoDownloadDependencies => ({
  allowedOrigins: new Set(["https://flatly.example"]),
  authorize: async () => "allowed",
  download: async () => ({ bytes: jpeg }),
  ...overrides,
});

const request = (
  options: {
    method?: string;
    path?: string;
    authorization?: string | null;
    origin?: string;
  } = {},
) => {
  const headers = new Headers();
  if (options.authorization !== null)
    headers.set("authorization", options.authorization ?? "Bearer token");
  if (options.origin) headers.set("origin", options.origin);
  const url = new URL("https://function.example/room-photo-download");
  url.searchParams.set("path", options.path ?? path);
  url.searchParams.set("cacheNonce", "n1");
  return new Request(url, { method: options.method ?? "GET", headers });
};

test("authorizes each download at origin and forbids caching", async () => {
  const checks: string[] = [];
  const handler = createPhotoDownloadHandler(
    dependencies({
      authorize: async (token, requested) => {
        checks.push(`${token} ${requested}`);
        return "allowed";
      },
    }),
  );
  for (let i = 0; i < 2; i++) {
    const response = await handler(request());
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.equal(
      response.headers.get("cache-control"),
      "private, no-store, max-age=0",
    );
    assert.equal(response.headers.get("pragma"), "no-cache");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), jpeg);
  }
  assert.deepEqual(checks, [`token ${path}`, `token ${path}`]);
});

test("a revoked viewer gets the same response as a missing object", async () => {
  let downloaded = false;
  const revoked = createPhotoDownloadHandler(
    dependencies({
      authorize: async () => "denied",
      download: async () => {
        downloaded = true;
        return { bytes: jpeg };
      },
    }),
  );
  const denied = await revoked(request());
  assert.equal(denied.status, 404);
  assert.equal(downloaded, false, "bytes are never read for a denied viewer");
  assert.equal(
    denied.headers.get("cache-control"),
    "private, no-store, max-age=0",
  );

  const missing = createPhotoDownloadHandler(
    dependencies({ download: async () => null }),
  );
  const absent = await missing(request());
  assert.equal(absent.status, 404);
  assert.deepEqual(await absent.json(), await denied.json());
});

test("rejects missing tokens, expired sessions, bad paths and methods", async () => {
  const handler = createPhotoDownloadHandler(dependencies());
  assert.equal((await handler(request({ authorization: null }))).status, 401);
  assert.equal(
    (await handler(request({ authorization: "Bearer a b" }))).status,
    401,
  );
  assert.equal((await handler(request({ method: "POST" }))).status, 405);
  for (const bad of [
    "",
    "../secret.jpg",
    `${owner}/../other/x.jpg`,
    `${owner}/x.gif`,
    `${owner}/nested/x.jpg`,
    "not-a-uuid/x.jpg",
  ])
    assert.equal((await handler(request({ path: bad }))).status, 404, bad);

  const expired = createPhotoDownloadHandler(
    dependencies({ authorize: async () => "unauthenticated" }),
  );
  assert.equal((await expired(request())).status, 401);
});

test("fails closed without leaking infrastructure errors", async () => {
  const authDown = createPhotoDownloadHandler(
    dependencies({
      authorize: async () => {
        throw new Error("sensitive auth failure");
      },
    }),
  );
  const authResponse = await authDown(request());
  assert.equal(authResponse.status, 503);
  assert.equal((await authResponse.text()).includes("sensitive"), false);

  const storageDown = createPhotoDownloadHandler(
    dependencies({
      download: async () => {
        throw new Error("sensitive storage failure");
      },
    }),
  );
  assert.equal((await storageDown(request())).status, 503);

  const notImage = createPhotoDownloadHandler(
    dependencies({
      download: async () => ({ bytes: new TextEncoder().encode("<html>") }),
    }),
  );
  assert.equal((await notImage(request())).status, 502);

  const oversized = new Uint8Array(5_000_001);
  oversized.set(jpeg);
  const tooLarge = createPhotoDownloadHandler(
    dependencies({ download: async () => ({ bytes: oversized }) }),
  );
  assert.equal((await tooLarge(request())).status, 502);
});

test("serves native clients and only allowlisted browser origins", async () => {
  const handler = createPhotoDownloadHandler(dependencies());
  const allowed = await handler(request({ origin: "https://flatly.example" }));
  assert.equal(allowed.status, 200);
  assert.equal(
    allowed.headers.get("access-control-allow-origin"),
    "https://flatly.example",
  );
  const denied = await handler(request({ origin: "https://evil.example" }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);

  const preflight = await handler(
    request({ method: "OPTIONS", origin: "https://flatly.example" }),
  );
  assert.equal(preflight.status, 204);
  assert.match(
    preflight.headers.get("access-control-allow-methods") ?? "",
    /GET/,
  );
  assert.equal(
    (
      await handler(
        request({ method: "OPTIONS", origin: "https://evil.example" }),
      )
    ).status,
    403,
  );
});

test("identifies images from their bytes and validates object paths", () => {
  assert.equal(sniffImageType(jpeg), "image/jpeg");
  assert.equal(
    sniffImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])),
    "image/png",
  );
  assert.equal(
    sniffImageType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")),
    "image/webp",
  );
  assert.equal(sniffImageType(new TextEncoder().encode("GIF89a")), null);
  assert.equal(isPhotoPath(path), true);
  assert.equal(isPhotoPath(`${owner}/legacy-name.webp`), true);
  assert.equal(isPhotoPath(`${owner}/a.jpg?x=1`), false);
});
