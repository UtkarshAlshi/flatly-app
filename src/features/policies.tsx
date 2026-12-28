import { useCallback } from "react";
import { Linking } from "react-native";
import { api, useSession } from "../data/session";
import type { AccountStatus, Policies } from "../domain/model";
import { Button, Copy, Header, Notice, Page } from "../ui/kit";
import { useAction, useLoad } from "../ui/remote";
import { AccountControls } from "./account-controls";

function Links({ policies }: { policies: Policies }) {
  const action = useAction();
  const open = (url: string) =>
    void action.run(async () => {
      try {
        await Linking.openURL(url);
      } catch {
        throw Error("Couldn’t open that link on this device.");
      }
    });
  return (
    <>
      <Button
        title="Terms of use"
        tone="plain"
        onPress={() => open(policies.terms)}
      />
      <Button
        title="Privacy policy"
        tone="plain"
        onPress={() => open(policies.privacy)}
      />
      <Button
        title="Community rules"
        tone="plain"
        onPress={() => open(policies.rules)}
      />
      <Button
        title="Contact support"
        tone="plain"
        onPress={() => open("mailto:" + policies.support)}
      />
      <Copy kind="small" selectable>
        {policies.support}
      </Copy>
      {!!action.error && <Notice error body={action.error} />}
    </>
  );
}

/** The published policy links, or nothing until an operator publishes them. */
export function PolicyLinks() {
  const load = useLoad(useCallback(() => api.policies(), []));
  return load.value ? <Links policies={load.value} /> : null;
}

/** Replaces the app while someone is suspended or has terms to accept. */
export function AccountGate({ gate }: { gate: AccountStatus }) {
  const { reload } = useSession();
  const action = useAction();
  const { policies } = gate;
  if (gate.status === "deleted")
    return (
      <Page>
        <Header
          title="Account deleted"
          subtitle="This account was deleted and can’t be used again."
        />
        <AccountControls />
      </Page>
    );
  if (gate.status === "suspended")
    return (
      <Page>
        <Header
          title="Your account is suspended"
          subtitle="You can’t browse, message or list a room while it is suspended."
        />
        {!!gate.reason && (
          <Notice title="Reason" body={"A report about: " + gate.reason} />
        )}
        {policies && (
          <>
            <Copy>
              If you think this is a mistake, email support from the address you
              sign in with and explain why.
            </Copy>
            <Links policies={policies} />
          </>
        )}
        <Button
          title="Check again"
          tone="outline"
          busy={action.busy}
          onPress={() => void action.run(reload)}
        />
        <AccountControls />
      </Page>
    );
  return (
    <Page>
      <Header
        title="Before you continue"
        subtitle="Read these, then agree to use Flatly. You must be 18 or over."
      />
      {policies && <Links policies={policies} />}
      {!!action.error && <Notice error body={action.error} />}
      <Button
        title="I agree to the terms and community rules"
        tone="lime"
        busy={action.busy}
        disabled={!policies}
        onPress={() =>
          void action.run(async () => {
            try {
              await api.acceptPolicies(policies!.version);
            } finally {
              // A newer version may have been published meanwhile.
              await reload();
            }
          })
        }
      />
      <AccountControls />
    </Page>
  );
}
