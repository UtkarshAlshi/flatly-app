import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const resolve = createRequire(import.meta.url);
const queryString = createRequire(
  resolve.resolve("expo-router/package.json"),
).resolve("query-string");
const original = "require('decode-uri-component');";
const patched = "require('decode-uri-component').default;";
const source = readFileSync(queryString, "utf8");
if (source.includes(original)) {
  writeFileSync(queryString, source.replace(original, patched));
} else if (!source.includes(patched)) {
  throw Error("Review Flatly's query-string patch after updating Expo Router.");
}
const parsed = resolve(queryString).parse("area=Koregaon%20Park");
if (parsed.area !== "Koregaon Park")
  throw Error("Expo Router decoder patch failed.");
