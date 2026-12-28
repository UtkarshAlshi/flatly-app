const { createHash } = require("node:crypto");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// Expo inlines these values. Distinct environments must not share transforms.
const publicEnv = [
  process.env.EXPO_PUBLIC_FLATLY_MODE,
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  process.env.EXPO_PUBLIC_FLATLY_WEB_LIVE,
];
const fingerprint = createHash("sha256")
  .update(JSON.stringify(publicEnv))
  .digest("hex");
config.cacheVersion = `${config.cacheVersion ?? "1.0"}-flatly-${fingerprint}`;

module.exports = config;
