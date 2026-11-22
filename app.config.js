// Expo substitutes EXPO_PUBLIC_* values into bundles. Reject privileged keys
// before Metro can embed them, even if the app is configured for display demo.
module.exports = ({ config }) => {
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (key && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error(
      "Use a Supabase publishable key (sb_publishable_…) in the Expo environment.",
    );
  }
  if (process.env.EAS_BUILD_PROFILE === "beta") {
    const stagingUrl = "https://flatlystagingexample.supabase.co";
    if (process.env.EXPO_PUBLIC_SUPABASE_URL !== stagingUrl || !key) {
      throw new Error(
        "The beta build requires the pinned Flatly staging URL and publishable key.",
      );
    }
  }
  return config;
};
