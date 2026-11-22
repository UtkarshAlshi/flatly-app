import assert from "node:assert/strict";
import test from "node:test";

import {
  addPhotoPath,
  pendingPhotoPath,
  photoPreviewUri,
  removePhotoPath,
  replacePhotoPath,
  resolveListingPhotoUploads,
} from "../src/data/listing-photos";

test("adds, replaces and removes room photos without changing their order", () => {
  const existing = ["owner/one.jpg", "owner/two.jpg"];
  const pending = pendingPhotoPath("replacement");
  assert.deepEqual(addPhotoPath(existing, pending), [...existing, pending]);
  assert.deepEqual(replacePhotoPath(existing, existing[0], pending), [
    pending,
    existing[1],
  ]);
  assert.deepEqual(removePhotoPath(existing, existing[0]), [existing[1]]);
  assert.throws(() => addPhotoPath(["1", "2", "3", "4"], pending), /up to 4/);
});

test("uploads only pending photos and reports each successful replacement", async () => {
  const first = pendingPhotoPath("first");
  const second = pendingPhotoPath("second");
  const completed: string[] = [];
  const uploaded: string[] = [];
  const paths = await resolveListingPhotoUploads({
    paths: ["owner/existing.jpg", first, second],
    previews: { [first]: "file://first", [second]: "file://second" },
    demo: false,
    upload: async (uri) => {
      uploaded.push(uri);
      return `owner/${uploaded.length}.jpg`;
    },
    onUploaded(local, remote) {
      completed.push(`${local}->${remote}`);
    },
  });
  assert.deepEqual(paths, ["owner/existing.jpg", "owner/1.jpg", "owner/2.jpg"]);
  assert.deepEqual(uploaded, ["file://first", "file://second"]);
  assert.equal(completed.length, 2);
});

test("preserves completed upload progress when a later upload fails", async () => {
  const first = pendingPhotoPath("first");
  const second = pendingPhotoPath("second");
  const completed: string[] = [];
  await assert.rejects(
    resolveListingPhotoUploads({
      paths: [first, second],
      previews: { [first]: "file://first", [second]: "file://second" },
      demo: false,
      upload: async (uri) => {
        if (uri.endsWith("second")) throw new Error("offline");
        return "owner/first.jpg";
      },
      onUploaded(_local, remote) {
        completed.push(remote);
      },
    }),
    /offline/,
  );
  assert.deepEqual(completed, ["owner/first.jpg"]);
});

test("uses downloaded previews for redisplay and fails closed when bytes disappeared", async () => {
  assert.equal(
    photoPreviewUri(
      "owner/photo.jpg",
      {
        "owner/photo.jpg": "data:image/jpeg;base64,preview",
      },
      false,
    ),
    "data:image/jpeg;base64,preview",
  );
  assert.equal(photoPreviewUri("demo-photo", {}, true), "demo-photo");
  assert.equal(photoPreviewUri("owner/photo.jpg", {}, false), undefined);
  await assert.rejects(
    resolveListingPhotoUploads({
      paths: [pendingPhotoPath("missing")],
      previews: {},
      demo: false,
      upload: async () => "unused",
    }),
    /no longer available/,
  );
});
