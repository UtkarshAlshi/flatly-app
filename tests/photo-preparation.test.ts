import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PhotoPreparationError,
  ROOM_PHOTO_TARGET_EDGE,
  TRUSTED_PHOTO_JPEG_QUALITIES,
  TRUSTED_PHOTO_MAX_BYTES,
  TRUSTED_PHOTO_MAX_HEIGHT,
  TRUSTED_PHOTO_MAX_PIXELS,
  TRUSTED_PHOTO_MAX_WIDTH,
  fitTrustedPhotoDimensions,
  photoDimensionsAllowed,
  photoPreparationMessage,
  prepareTrustedPhoto,
  type PhotoDimensions,
  type PhotoPreparationProcessor,
} from "../src/data/photo-preparation";
import {
  PHOTO_INPUT_LIMIT_BYTES,
  PHOTO_MAX_HEIGHT,
  PHOTO_MAX_PIXELS,
  PHOTO_MAX_WIDTH,
} from "../supabase/functions/_shared/photo-validation";

type FakeImage = PhotoDimensions & { source: string };

function processor(
  source: PhotoDimensions,
  encodedSize: (image: FakeImage, quality: number) => number = () => 512_000,
) {
  const resized: PhotoDimensions[] = [];
  const qualities: number[] = [];
  const fake: PhotoPreparationProcessor<FakeImage> = {
    async load(uri) {
      return { ...source, source: uri };
    },
    async resize(image, dimensions) {
      resized.push(dimensions);
      return { ...dimensions, source: image.source };
    },
    async encodeJpeg(image, quality) {
      qualities.push(quality);
      return new ArrayBuffer(encodedSize(image, quality));
    },
  };
  return { fake, resized, qualities };
}

test("client preparation limits stay aligned with the trusted uploader", () => {
  assert.equal(TRUSTED_PHOTO_MAX_BYTES, PHOTO_INPUT_LIMIT_BYTES);
  assert.equal(TRUSTED_PHOTO_MAX_WIDTH, PHOTO_MAX_WIDTH);
  assert.equal(TRUSTED_PHOTO_MAX_HEIGHT, PHOTO_MAX_HEIGHT);
  assert.equal(TRUSTED_PHOTO_MAX_PIXELS, PHOTO_MAX_PIXELS);
  assert.ok(ROOM_PHOTO_TARGET_EDGE <= PHOTO_MAX_WIDTH);
  assert.ok(ROOM_PHOTO_TARGET_EDGE <= PHOTO_MAX_HEIGHT);
  assert.ok(ROOM_PHOTO_TARGET_EDGE ** 2 <= PHOTO_MAX_PIXELS);
});

test("resizes a full-resolution 4032x3024 JPEG to the room photo target", async () => {
  const { fake, resized, qualities } = processor({
    width: 4032,
    height: 3024,
  });
  const bytes = await prepareTrustedPhoto("photo.jpg", fake);
  assert.equal(bytes.byteLength, 512_000);
  assert.deepEqual(resized, [{ width: 1600, height: 1200 }]);
  assert.deepEqual(qualities, [TRUSTED_PHOTO_JPEG_QUALITIES[0]]);
  assert.ok(photoDimensionsAllowed(resized[0]));
});

test("constrains oversized landscape, portrait and square dimensions", () => {
  assert.deepEqual(fitTrustedPhotoDimensions({ width: 8000, height: 1000 }), {
    width: 1600,
    height: 200,
  });
  assert.deepEqual(fitTrustedPhotoDimensions({ width: 1000, height: 8000 }), {
    width: 200,
    height: 1600,
  });
  assert.deepEqual(fitTrustedPhotoDimensions({ width: 3024, height: 4032 }), {
    width: 1200,
    height: 1600,
  });
  assert.deepEqual(fitTrustedPhotoDimensions({ width: 5000, height: 5000 }), {
    width: 1600,
    height: 1600,
  });
});

test("keeps an ordinary valid image at its decoded orientation and size", async () => {
  const { fake, resized } = processor({ width: 1200, height: 1600 });
  await prepareTrustedPhoto("ordinary.jpg", fake);
  assert.deepEqual(resized, []);
});

test("uses bounded compression and one downscale rather than uploading too many bytes", async () => {
  const { fake, resized, qualities } = processor(
    { width: 4000, height: 3000 },
    (image) => (image.width === 1600 ? TRUSTED_PHOTO_MAX_BYTES + 1 : 900_000),
  );
  const bytes = await prepareTrustedPhoto("detailed.jpg", fake);
  assert.equal(bytes.byteLength, 900_000);
  assert.deepEqual(qualities, [...TRUSTED_PHOTO_JPEG_QUALITIES, 0.82]);
  assert.deepEqual(resized, [
    { width: 1600, height: 1200 },
    { width: 1360, height: 1020 },
  ]);
});

test("sanitizes processing failures and rejects invalid dimensions", async () => {
  const failing: PhotoPreparationProcessor<FakeImage> = {
    async load() {
      throw new Error("private native decoder details");
    },
    async resize(image) {
      return image;
    },
    async encodeJpeg() {
      return new ArrayBuffer(1);
    },
  };
  await assert.rejects(
    prepareTrustedPhoto("broken.jpg", failing),
    (error: unknown) =>
      error instanceof PhotoPreparationError && error.failure === "processing",
  );
  assert.equal(
    photoPreparationMessage(new PhotoPreparationError("processing")),
    "Couldn’t process that photo. Choose a standard JPEG, PNG, or WebP image and try again.",
  );
  assert.throws(
    () => fitTrustedPhotoDimensions({ width: 0, height: 1200 }),
    PhotoPreparationError,
  );
});

test("does not upload an image that remains over the byte limit", async () => {
  const { fake } = processor(
    { width: 4000, height: 3000 },
    () => TRUSTED_PHOTO_MAX_BYTES + 1,
  );
  await assert.rejects(
    prepareTrustedPhoto("still-too-large.jpg", fake),
    (error: unknown) =>
      error instanceof PhotoPreparationError && error.failure === "too_large",
  );
  assert.equal(
    photoPreparationMessage(new PhotoPreparationError("too_large")),
    "This photo is too detailed to upload. Choose a smaller photo and try again.",
  );
});
