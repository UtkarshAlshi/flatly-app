import { Redirect, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { demo } from "../src/data/demo";
import { client, isDemo, supabase } from "../src/data/live";
import { authFailure } from "../src/data/live-errors";
import { useSession } from "../src/data/session";
import { AccountGate, PolicyLinks } from "../src/features/policies";
import { Button, Copy, Field, Header, Notice, Page } from "../src/ui/kit";
import { useAction } from "../src/ui/remote";
export default function Auth() {
  const { intent } = useLocalSearchParams<{ intent: string }>();
  const [join, setJoin] = useState(intent !== "login");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const { profile, gate, reload, error: sessionError } = useSession();
  const action = useAction();
  if (gate) return <AccountGate gate={gate} />;
  if (profile)
    return <Redirect href={profile.complete ? "/discover" : "/onboarding"} />;
  const submit = (resend = false) =>
    action.run(async () => {
      if (isDemo) {
        await demo.signIn();
        await reload();
        return;
      }
      const address = email.trim();
      if (!/^\S+@\S+\.\S+$/.test(address))
        throw Error("Enter a valid email address.");
      const auth = client().auth;
      const verifying = sent && !resend;
      if (verifying && !/^\d{6}$/.test(code.trim()))
        throw Error("Enter the six digits from your email.");
      const response = verifying
        ? await auth.verifyOtp({
            email: address,
            token: code.trim(),
            type: "email",
          })
        : await auth.signInWithOtp({
            email: address,
            options: { shouldCreateUser: join },
          });
      if (response.error) throw authFailure(response.error, verifying);
      if (verifying) await reload();
      else {
        setCode("");
        setSent(true);
      }
    });
  return (
    <Page>
      <Header
        back
        title={
          isDemo
            ? "Try Flatly"
            : join
              ? "Make yourself at home"
              : "Welcome back"
        }
        subtitle={
          isDemo
            ? "Explore a fictional Pune marketplace with data saved only on this device."
            : sent
              ? "Enter the sign-in code from your email."
              : "Sign in with a one-time email code. Flatly is for adults aged 18 and over."
        }
      />
      {!isDemo && !supabase && (
        <Notice
          error
          body="Live authentication needs Supabase configuration."
        />
      )}
      {!isDemo && (
        <Field
          label="Email address"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          editable={!sent}
          keyboardType="email-address"
          placeholder="you@example.com"
        />
      )}
      {sent && (
        <Field
          label="Email code"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          autoComplete="one-time-code"
        />
      )}
      {!!(action.error || sessionError) && (
        <Notice error body={action.error || sessionError} />
      )}
      {!!sessionError && (
        <Button
          title="Retry loading your profile"
          tone="plain"
          disabled={action.busy}
          onPress={() => void action.run(reload)}
        />
      )}
      <Button
        title={
          isDemo
            ? "Enter demo"
            : sent
              ? "Verify and continue"
              : "Email me a code"
        }
        busy={action.busy}
        disabled={!isDemo && !supabase}
        onPress={() => void submit()}
        tone="lime"
      />
      {sent ? (
        <>
          <Button
            title="Request a new code"
            tone="plain"
            disabled={action.busy}
            onPress={() => void submit(true)}
          />
          <Button
            disabled={action.busy}
            title="Change email"
            tone="plain"
            onPress={() => {
              setSent(false);
              setCode("");
            }}
          />
        </>
      ) : (
        !isDemo && (
          <Button
            title={join ? "I already have an account" : "Create an account"}
            tone="plain"
            onPress={() => setJoin(!join)}
          />
        )
      )}
      {!isDemo && !!supabase && <PolicyLinks />}
      {isDemo && (
        <Copy kind="small">
          No email address or real personal information is needed for the demo.
        </Copy>
      )}
    </Page>
  );
}
