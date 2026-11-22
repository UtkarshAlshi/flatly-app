import assert from "node:assert/strict";
import { test } from "node:test";
import {
  newPrivatePhotoNonce,
  privatePhotoUrl,
} from "../src/data/private-photo";

test("private photo URLs encode the object path and bypass a prior CDN key", () => {
  assert.equal(
    privatePhotoUrl(
      "https://project.supabase.co/",
      "owner id/photo #1.jpg",
      "request/1",
    ),
    "https://project.supabase.co/storage/v1/object/authenticated/room-photos/owner%20id/photo%20%231.jpg?cacheNonce=request%2F1",
  );
});

test("private photo URLs require a cache nonce", () => {
  assert.throws(
    () => privatePhotoUrl("https://project.supabase.co", "photo.jpg", ""),
    /cache nonce is required/,
  );
});

test("private photo requests receive distinct nonces", () => {
  assert.notEqual(newPrivatePhotoNonce(), newPrivatePhotoNonce());
});
