import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import jpeg from "jpeg-js";

import { assertSamePhoto } from "../scripts/same-photo";

test("accepts a re-encoded photo and refuses a cut-off or different one", async () => {
  const uploaded = await readFile(
    new URL("../assets/baner.jpg", import.meta.url),
  );
  const image = jpeg.decode(uploaded, { useTArray: true });
  const stored = jpeg.encode(image, 82).data;
  assertSamePhoto(stored, uploaded);

  for (const length of [3, stored.length >> 1, stored.length - 2])
    assert.throws(() => assertSamePhoto(stored.subarray(0, length), uploaded));

  const blank = { ...image, data: new Uint8Array(image.data.length) };
  assert.throws(() => assertSamePhoto(jpeg.encode(blank, 82).data, uploaded));
});
