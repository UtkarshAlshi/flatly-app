// Expo substitutes EXPO_PUBLIC_* values into bundles. Reject privileged keys
// before Metro can embed them, even if the app is configured for display demo.
module.exports = ({ config }) => {
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (key && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error(
      "Use a Supabase publishable key (sb_publishable_…) in the Expo environment.",
    );
  }
  return config;
};
