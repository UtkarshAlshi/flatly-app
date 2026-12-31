import assert from "node:assert/strict";
import test from "node:test";

import { emailCode, typedText } from "../src/ui/typed-text";

test("reads the text a field shows when its last change was never reported", async () => {
  const text = typedText();
  text.changed("12345");
  let focused = true;
  const input = {
    isFocused: () => focused,
    blur: () => {
      focused = false;
      setTimeout(() => text.ended("123456"), 5);
    },
  };
  assert.equal(await text.read(input), "123456");
  assert.equal(await text.read(input), "123456", "a second press");
});

test("uses the last reported text when a field does not answer", async () => {
  const text = typedText(5);
  text.changed("123456");
  assert.equal(await text.read(null), "123456");
  assert.equal(
    await text.read({ isFocused: () => true, blur: () => {} }),
    "123456",
  );
});

test("accepts a typed or pasted six-digit code and nothing else", () => {
  for (const text of [
    "123456",
    " 123456\n",
    "123 456",
    "123-456",
    "\u200b123456\u00a0",
    "Enter this code: 123456.",
  ])
    assert.equal(emailCode(text), "123456", JSON.stringify(text));
  for (const text of ["", "12345", "1234567", "123456 789012", "abcdef"])
    assert.equal(emailCode(text), null, JSON.stringify(text));
});
