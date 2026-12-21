import assert from "node:assert/strict";
import { test } from "node:test";
import {
  newPrivatePhotoNonce,
  privatePhotoUrl,
} from "../src/data/private-photo";

test("private photos go through the no-store proxy with an encoded path", () => {
  assert.equal(
    privatePhotoUrl(
      "https://project.supabase.co/",
      "owner id/photo #1.jpg",
      "request/1",
    ),
    "https://project.supabase.co/functions/v1/room-photo-download?path=owner%20id%2Fphoto%20%231.jpg&cacheNonce=request%2F1",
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

test("private photo URLs never address Storage directly", () => {
  const url = privatePhotoUrl("https://project.supabase.co", "a/b.jpg", "n");
  assert.equal(url.includes("/storage/v1/"), false);
});
