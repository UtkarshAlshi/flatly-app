import { useSession } from "../../src/data/session";
import { ProfileForm } from "../../src/features/profile-form";
export default function Preferences() {
  const { profile } = useSession();
  return profile ? <ProfileForm initial={profile} mode="preferences" /> : null;
}
