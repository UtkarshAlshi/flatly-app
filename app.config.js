// Expo substitutes EXPO_PUBLIC_* values into bundles. Reject privileged keys
// before Metro can embed them, even if the app is configured for display demo.
const stagingUrl = "https://flatlystagingexample.supabase.co";
module.exports = ({ config }) => {
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (key && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error(
      "Use a Supabase publishable key (sb_publishable_…) in the Expo environment.",
    );
  }
  if (process.env.EAS_BUILD_PROFILE === "beta") {
    if (process.env.EXPO_PUBLIC_SUPABASE_URL !== stagingUrl || !key) {
      throw new Error(
        "The beta build requires the pinned Flatly staging URL and publishable key.",
      );
    }
  }
  // Real-user builds must never reach the synthetic staging project.
  if (
    ["direct-beta", "play-beta", "production"].includes(
      process.env.EAS_BUILD_PROFILE,
    )
  ) {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
    if (
      process.env.EXPO_PUBLIC_FLATLY_MODE !== "live" ||
      !/^https:\/\/[a-z0-9.-]+$/.test(url) ||
      url === stagingUrl ||
      !key
    ) {
      throw new Error(
        "A release build requires live mode and its own Supabase project, not staging.",
      );
    }
  }
  return config;
};
