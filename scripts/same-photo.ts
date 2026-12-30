import assert from "node:assert/strict";
import jpeg from "jpeg-js";

import { inspectJpeg } from "../supabase/functions/_shared/photo-validation";

/**
 * Checks that a downloaded photo is complete and shows the uploaded image. The
 * upload function re-encodes photos, so their bytes never match exactly.
 */
export function assertSamePhoto(downloaded: Uint8Array, uploaded: Uint8Array) {
  inspectJpeg(downloaded);
  const [actual, expected] = [downloaded, uploaded].map((bytes) =>
    jpeg.decode(bytes, { useTArray: true, tolerantDecoding: false }),
  );
  assert.deepEqual(
    [actual.width, actual.height],
    [expected.width, expected.height],
  );
  let difference = 0;
  for (let index = 0; index < expected.data.length; index++)
    difference += Math.abs(actual.data[index] - expected.data[index]);
  assert.ok(
    difference / expected.data.length < 8,
    "the photo shows another image",
  );
}
