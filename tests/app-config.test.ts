import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const configure = require("../app.config.js") as (input: {
  config: Record<string, unknown>;
}) => Record<string, unknown>;

test("Expo configuration accepts only a publishable Supabase client key", () => {
  const previous = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  try {
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY =
      "sb_secret_privileged_keys_never_belong_in_a_client";
    assert.throws(() => configure({ config: {} }), /publishable key/);

    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
    assert.deepEqual(configure({ config: { name: "Flatly" } }), {
      name: "Flatly",
    });
  } finally {
    if (previous === undefined) {
      delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    } else {
      process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previous;
    }
  }
});

test("beta app configuration requires the pinned staging client settings", () => {
  const names = [
    "EAS_BUILD_PROFILE",
    "EXPO_PUBLIC_SUPABASE_URL",
    "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  ] as const;
  const previous = Object.fromEntries(
    names.map((name) => [name, process.env[name]]),
  );
  try {
    process.env.EAS_BUILD_PROFILE = "beta";
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    assert.throws(() => configure({ config: {} }), /requires.*staging/i);

    process.env.EXPO_PUBLIC_SUPABASE_URL =
      "https://another-project.supabase.co";
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
    assert.throws(() => configure({ config: {} }), /requires.*staging/i);

    process.env.EXPO_PUBLIC_SUPABASE_URL =
      "https://flatlystagingexample.supabase.co";
    assert.deepEqual(configure({ config: { name: "Flatly" } }), {
      name: "Flatly",
    });
  } finally {
    for (const name of names) {
      const value = previous[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("internal beta builds are pinned to staging and version locally", () => {
  const app = JSON.parse(readFileSync("app.json", "utf8")) as {
    expo: {
      version: string;
      ios: { buildNumber: string };
      android: { versionCode: number };
    };
  };
  const eas = JSON.parse(readFileSync("eas.json", "utf8")) as {
    cli: { appVersionSource: string };
    build: {
      beta: {
        distribution: string;
        autoIncrement: boolean;
        environment: string;
        android: { buildType: string };
        env: Record<string, string>;
      };
    };
  };

  assert.equal(app.expo.version, "0.1.6");
  assert.equal(app.expo.ios.buildNumber, "7");
  assert.equal(app.expo.android.versionCode, 7);
  assert.equal(eas.cli.appVersionSource, "local");
  assert.equal(eas.build.beta.autoIncrement, false);
  assert.equal(eas.build.beta.distribution, "internal");
  assert.equal(eas.build.beta.android.buildType, "apk");
  assert.equal(eas.build.beta.environment, "preview");
  assert.deepEqual(eas.build.beta.env, {
    EXPO_PUBLIC_FLATLY_MODE: "live",
    EXPO_PUBLIC_SUPABASE_URL: "https://flatlystagingexample.supabase.co",
  });
});

test("release builds refuse staging, demo mode and missing settings", () => {
  const names = [
    "EAS_BUILD_PROFILE",
    "EXPO_PUBLIC_FLATLY_MODE",
    "EXPO_PUBLIC_SUPABASE_URL",
    "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  ] as const;
  const previous = Object.fromEntries(
    names.map((name) => [name, process.env[name]]),
  );
  const build = (values: (string | undefined)[]) => {
    names.forEach((name, index) => {
      const value = values[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
    return configure({ config: {} });
  };
  const key = "sb_publishable_test";
  const own = "https://flatly-beta.supabase.co";
  const staging = "https://flatlystagingexample.supabase.co";
  try {
    for (const profile of ["direct-beta", "play-beta", "production"]) {
      assert.deepEqual(build([profile, "live", own, key]), {});
      assert.throws(() => build([profile, "live", staging, key]), /staging/);
      assert.throws(() => build([profile, "demo", own, key]), /live mode/);
      assert.throws(() => build([profile, "live", undefined, key]), /release/);
      assert.throws(() => build([profile, "live", own, undefined]), /release/);
    }
    assert.deepEqual(build(["beta", "live", staging, key]), {});
  } finally {
    for (const name of names) {
      const value = previous[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
