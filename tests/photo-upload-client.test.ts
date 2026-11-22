import assert from "node:assert/strict";
import test from "node:test";

import {
  TrustedPhotoUploadError,
  trustedPhotoPath,
  trustedPhotoUploadUrl,
  uploadTrustedPhoto,
} from "../src/data/photo-upload";

test("builds the trusted room-photo upload endpoint", () => {
  assert.equal(
    trustedPhotoUploadUrl("https://project.supabase.co/"),
    "https://project.supabase.co/functions/v1/room-photo-upload",
  );
});

test("accepts only a server path owned by the authenticated user", () => {
  const owner = "32851c63-8a77-4636-b3a0-830d0b4f2e23";
  assert.equal(
    trustedPhotoPath(
      { path: `${owner}/46d2d269-d5f9-4d3f-a01e-40476b23755a.jpg` },
      owner,
    ),
    `${owner}/46d2d269-d5f9-4d3f-a01e-40476b23755a.jpg`,
  );
  assert.throws(
    () =>
      trustedPhotoPath(
        { path: "46d2d269-d5f9-4d3f-a01e-40476b23755a/foreign.jpg" },
        owner,
      ),
    /ownership path/,
  );
});

test("sends bytes only to the authenticated trusted upload endpoint", async () => {
  const owner = "32851c63-8a77-4636-b3a0-830d0b4f2e23";
  const path = `${owner}/46d2d269-d5f9-4d3f-a01e-40476b23755a.jpg`;
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  let calledUrl = "";
  let calledInit: RequestInit | undefined;

  const result = await uploadTrustedPhoto({
    baseUrl: "https://project.supabase.co/",
    publishableKey: "sb_publishable_test",
    accessToken: "user-jwt",
    authenticatedUserId: owner,
    bytes,
    request: async (input, init) => {
      calledUrl = String(input);
      calledInit = init;
      return Response.json({ path }, { status: 201 });
    },
  });

  assert.equal(
    calledUrl,
    "https://project.supabase.co/functions/v1/room-photo-upload",
  );
  assert.equal(calledInit?.method, "POST");
  assert.deepEqual(calledInit?.body, bytes);
  const headers = new Headers(calledInit?.headers);
  assert.equal(headers.get("authorization"), "Bearer user-jwt");
  assert.equal(headers.get("apikey"), "sb_publishable_test");
  assert.equal(headers.get("content-type"), "image/jpeg");
  assert.equal(headers.has("origin"), false);
  assert.ok(calledInit?.signal);
  assert.equal(result, path);
});

test("fails closed on rejected or malformed trusted-upload responses", async () => {
  const options = {
    baseUrl: "https://project.supabase.co",
    publishableKey: "sb_publishable_test",
    accessToken: "user-jwt",
    authenticatedUserId: "32851c63-8a77-4636-b3a0-830d0b4f2e23",
    bytes: new ArrayBuffer(0),
  };
  await assert.rejects(
    uploadTrustedPhoto({
      ...options,
      request: async () => Response.json({ error: "denied" }, { status: 403 }),
    }),
    (error: unknown) =>
      error instanceof TrustedPhotoUploadError && error.failure === "forbidden",
  );
  await assert.rejects(
    uploadTrustedPhoto({
      ...options,
      request: async () => Response.json({ path: "another-user/file.jpg" }),
    }),
    (error: unknown) =>
      error instanceof TrustedPhotoUploadError &&
      error.failure === "invalid_response",
  );
});

test("classifies expired sessions, invalid images and unavailable service", async () => {
  const base = {
    baseUrl: "https://project.supabase.co",
    publishableKey: "sb_publishable_test",
    accessToken: "user-jwt",
    authenticatedUserId: "32851c63-8a77-4636-b3a0-830d0b4f2e23",
    bytes: new ArrayBuffer(1),
  };
  for (const [status, failure] of [
    [401, "unauthenticated"],
    [400, "invalid_image"],
    [413, "too_large"],
    [409, "quota"],
    [503, "unavailable"],
  ] as const) {
    await assert.rejects(
      uploadTrustedPhoto({
        ...base,
        request: async () => new Response(null, { status }),
      }),
      (error: unknown) =>
        error instanceof TrustedPhotoUploadError && error.failure === failure,
    );
  }
});

test("classifies network failures and an expired request timeout", async () => {
  const base = {
    baseUrl: "https://project.supabase.co",
    publishableKey: "sb_publishable_test",
    accessToken: "user-jwt",
    authenticatedUserId: "32851c63-8a77-4636-b3a0-830d0b4f2e23",
    bytes: new ArrayBuffer(1),
  };
  await assert.rejects(
    uploadTrustedPhoto({
      ...base,
      request: async () => {
        throw new Error("offline details");
      },
    }),
    (error: unknown) =>
      error instanceof TrustedPhotoUploadError && error.failure === "network",
  );
  await assert.rejects(
    uploadTrustedPhoto({
      ...base,
      timeoutMs: 5,
      request: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    }),
    (error: unknown) =>
      error instanceof TrustedPhotoUploadError && error.failure === "timeout",
  );
});

test("rejects privileged keys before making a request", async () => {
  let requested = false;
  await assert.rejects(
    uploadTrustedPhoto({
      baseUrl: "https://project.supabase.co",
      publishableKey: "sb_secret_not_for_clients",
      accessToken: "user-jwt",
      authenticatedUserId: "32851c63-8a77-4636-b3a0-830d0b4f2e23",
      bytes: new ArrayBuffer(1),
      request: async () => {
        requested = true;
        return new Response();
      },
    }),
    (error: unknown) =>
      error instanceof TrustedPhotoUploadError &&
      error.failure === "unauthenticated",
  );
  assert.equal(requested, false);
});
