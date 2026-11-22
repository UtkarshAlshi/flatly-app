import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import jpeg from "jpeg-js";

import {
  createOwnedPhotoPath,
  inspectJpeg,
  InvalidPhotoError,
  PHOTO_JPEG_QUALITY,
  validateAndNormalizeJpeg,
  type DecodedImage,
  type JpegCodec,
} from "../supabase/functions/_shared/photo-validation";

const fixture = new URL("../assets/baner.jpg", import.meta.url);

const frameOnlyJpeg = (width: number, height: number) =>
  Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xd9,
  ]);

const codecFor = (
  decoded: DecodedImage,
  output = frameOnlyJpeg(decoded.width, decoded.height),
): JpegCodec => ({
  decode: () => decoded,
  encode: (_image, quality) => {
    assert.equal(quality, PHOTO_JPEG_QUALITY);
    return output;
  },
});

test("inspects the dimensions of a real JPEG fixture", async () => {
  const bytes = new Uint8Array(await readFile(fixture));
  assert.deepEqual(inspectJpeg(bytes), { width: 883, height: 439 });
});

test("normalizes a fully decoded JPEG and preserves verified dimensions", () => {
  const input = frameOnlyJpeg(2, 1);
  const decoded = { width: 2, height: 1, data: new Uint8Array(8) };
  const result = validateAndNormalizeJpeg(input, codecFor(decoded));
  assert.deepEqual(inspectJpeg(result.bytes), { width: 2, height: 1 });
  assert.equal(result.width, 2);
  assert.equal(result.height, 1);
});

test("the production codec decodes and re-encodes pixels without trailing input data", async () => {
  const source = new Uint8Array(await readFile(fixture));
  const sentinel = new TextEncoder().encode("FLATLY_PRIVATE_TRAILING_METADATA");
  const input = new Uint8Array(source.length + sentinel.length);
  input.set(source);
  input.set(sentinel, source.length);

  const productionCodec: JpegCodec = {
    decode(bytes) {
      const decoded = jpeg.decode(bytes, {
        useTArray: true,
        formatAsRGBA: true,
        maxResolutionInMP: 12,
        maxMemoryUsageInMB: 96,
      });
      return {
        width: decoded.width,
        height: decoded.height,
        data: new Uint8Array(decoded.data),
      };
    },
    encode(image, quality) {
      return new Uint8Array(jpeg.encode(image, quality).data);
    },
  };

  const normalized = validateAndNormalizeJpeg(input, productionCodec);
  assert.deepEqual(inspectJpeg(normalized.bytes), { width: 883, height: 439 });
  assert.equal(
    Buffer.from(normalized.bytes).includes(Buffer.from(sentinel)),
    false,
  );
  assert.notDeepEqual(normalized.bytes, input);
});

test("rejects unsupported, malformed and undecodable files", () => {
  for (const bytes of [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
    Uint8Array.from([0xff, 0xd8, 0xff]),
    Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x20]),
  ]) {
    assert.throws(
      () =>
        validateAndNormalizeJpeg(
          bytes,
          codecFor({ width: 1, height: 1, data: new Uint8Array(4) }),
        ),
      InvalidPhotoError,
    );
  }

  assert.throws(
    () =>
      validateAndNormalizeJpeg(frameOnlyJpeg(1, 1), {
        decode: () => {
          throw new Error("decode failed");
        },
        encode: () => new Uint8Array(),
      }),
    /could not be decoded/,
  );
});

test("rejects oversized dimensions before decoding pixel data", () => {
  let decoded = false;
  assert.throws(
    () =>
      validateAndNormalizeJpeg(frameOnlyJpeg(5000, 3000), {
        decode: () => {
          decoded = true;
          return { width: 1, height: 1, data: new Uint8Array(4) };
        },
        encode: () => frameOnlyJpeg(1, 1),
      }),
    /dimensions/,
  );
  assert.equal(decoded, false);

  assert.throws(
    () =>
      validateAndNormalizeJpeg(
        frameOnlyJpeg(4000, 4000),
        codecFor({
          width: 4000,
          height: 4000,
          data: new Uint8Array(),
        }),
      ),
    /dimensions/,
  );
});

test("rejects decoder/header disagreement and invalid RGBA buffers", () => {
  assert.throws(
    () =>
      validateAndNormalizeJpeg(
        frameOnlyJpeg(2, 2),
        codecFor({ width: 1, height: 1, data: new Uint8Array(4) }),
      ),
    /do not match/,
  );
  assert.throws(
    () =>
      validateAndNormalizeJpeg(
        frameOnlyJpeg(2, 2),
        codecFor({ width: 2, height: 2, data: new Uint8Array(4) }),
      ),
    /pixel data/,
  );
});

test("rejects invalid normalized output", () => {
  assert.throws(
    () =>
      validateAndNormalizeJpeg(
        frameOnlyJpeg(1, 1),
        codecFor(
          { width: 1, height: 1, data: new Uint8Array(4) },
          Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
        ),
      ),
    /Only JPEG/,
  );
});

test("server-assigned object paths bind a UUID object to the authenticated owner", () => {
  const owner = "32851c63-8a77-4636-b3a0-830d0b4f2e23";
  const object = "46d2d269-d5f9-4d3f-a01e-40476b23755a";
  assert.equal(createOwnedPhotoPath(owner, object), `${owner}/${object}.jpg`);
  assert.throws(
    () => createOwnedPhotoPath("../../another-owner", object),
    /ownership path/,
  );
});
