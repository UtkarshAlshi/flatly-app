import { useRouter } from "expo-router";
import { useSession } from "../../src/data/session";
import { AccountControls } from "../../src/features/account-controls";
import { PolicyLinks } from "../../src/features/policies";
import {
  Button,
  Card,
  Choices,
  Copy,
  Header,
  Notice,
  Page,
} from "../../src/ui/kit";
import { useAction } from "../../src/ui/remote";
export default function Settings() {
  const { profile, save } = useSession();
  const router = useRouter();
  const action = useAction();
  if (!profile) return null;
  return (
    <Page>
      <Header back title="Account and privacy" />
      {profile.complete && (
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
      )}
      <Card>
        <Copy kind="sub">What others can see</Copy>
        <Copy>
          Eligible people see your display name, housing details and answers you
          choose to share. Email addresses are private. Keep your address and
          contact details out of your bio and room photos.
        </Copy>
        {profile.complete && (
          <Button
            title="Manage answer sharing"
            tone="outline"
            onPress={() => router.push("/preferences")}
          />
        )}
      </Card>
      {!!action.error && <Notice error body={action.error} />}
      <PolicyLinks />
      <AccountControls />
    </Page>
  );
}
