import { useRouter } from "expo-router";
import { useState } from "react";
import { isDemo } from "../data/live";
import { api, useSession } from "../data/session";
import { Button, Card, Copy, Field, Notice } from "../ui/kit";
import { useAction } from "../ui/remote";

/**
 * Sign out and account deletion. Shown wherever a signed-in person can end up,
 * including onboarding, suspension and an unaccepted policy.
 */
export function AccountControls() {
  const { reload } = useSession();
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const action = useAction();
  const leave = (deleteAccount: boolean) =>
    action.run(async () => {
      if (deleteAccount) await api.deleteAccount();
      else await api.signOut();
      // The demo emits no auth event, so clear the session here.
      await reload();
      router.replace("/");
    });
  return (
    <>
      {!!action.error && <Notice error body={action.error} />}
      <Button
        title="Sign out"
        tone="outline"
        busy={action.busy && !deleting}
        onPress={() => void leave(false)}
      />
      {!deleting ? (
        <Button
          title="Delete account"
          tone="plain"
          onPress={() => setDeleting(true)}
        />
      ) : (
        <Card>
          <Copy kind="sub">Delete your account?</Copy>
          <Copy>
            {isDemo
              ? "This clears your demo profile, listing and activity on this device."
              : "Your account is disabled immediately. Your profile, rooms and conversations are removed, and your sign-in and photos are deleted afterwards. If you were reported, the report is kept until it has been reviewed and for a limited time after that."}
          </Copy>
          <Field
            label="Type DELETE to confirm"
            value={confirmation}
            onChangeText={setConfirmation}
            autoCapitalize="characters"
          />
          <Button
            title="Delete account"
            tone="danger"
            busy={action.busy}
            disabled={confirmation !== "DELETE"}
            onPress={() => void leave(true)}
          />
          <Button
            title="Cancel"
            tone="plain"
            onPress={() => setDeleting(false)}
          />
        </Card>
      )}
    </>
  );
}
