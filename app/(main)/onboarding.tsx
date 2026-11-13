import { Redirect } from "expo-router";
import { useSession } from "../../src/data/session";
import { ProfileForm } from "../../src/features/profile-form";
export default function Onboarding() {
  const { profile } = useSession();
  return profile ? (
    <ProfileForm initial={profile} mode="onboarding" />
  ) : (
    <Redirect href="/" />
  );
}
