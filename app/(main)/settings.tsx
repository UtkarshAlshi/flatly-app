import { useRouter } from "expo-router";
import { useState } from "react";
import { isDemo } from "../../src/data/live";
import { api, useSession } from "../../src/data/session";
import {
  Button,
  Card,
  Choices,
  Copy,
  Field,
  Header,
  Notice,
  Page,
} from "../../src/ui/kit";
import { useAction } from "../../src/ui/remote";
export default function Settings() {
  const { profile, save, reload } = useSession();
  const router = useRouter();
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const action = useAction();
  if (!profile) return null;
  const leave = (deleteAccount: boolean) =>
    action.run(async () => {
      if (deleteAccount) await api.deleteAccount();
      else await api.signOut();
      await reload();
      router.replace("/");
    });
  return (
    <Page>
      <Header back title="Account and privacy" />
      <Card>
        <Copy kind="sub">Discovery visibility</Copy>
        <Copy>
          Hidden profiles and rooms stop appearing in discovery. Existing
          connections can still message you unless blocked.
        </Copy>
        <Choices
          values={["Visible", "Hidden"]}
          current={profile.visible ? "Visible" : "Hidden"}
          onSelect={(option) =>
            void action.run(() =>
              save({ ...profile, visible: option === "Visible" }),
            )
          }
        />
      </Card>
      <Card>
        <Copy kind="sub">What others can see</Copy>
        <Copy>
          Eligible people see your display name, housing details and answers you
          choose to share. Email addresses are private. Keep your address and
          contact details out of your bio and room photos.
        </Copy>
        <Button
          title="Manage answer sharing"
          tone="outline"
          onPress={() => router.push("/preferences")}
        />
      </Card>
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
              : "Your account is disabled immediately. Your profile, rooms and conversations are removed. The operator completes Auth and media deletion."}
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
    </Page>
  );
}
