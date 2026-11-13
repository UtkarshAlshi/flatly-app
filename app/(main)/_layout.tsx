import { Redirect, Stack } from "expo-router";
import { useSession } from "../../src/data/session";
import { Button, Notice, Page, c } from "../../src/ui/kit";
export default function Main() {
  const { profile, loading, error, reload } = useSession();
  if (loading)
    return (
      <Page>
        <Notice body="Opening Flatly…" />
      </Page>
    );
  if (error && !profile)
    return (
      <Page>
        <Notice error body={error} />
        <Button title="Retry" onPress={() => void reload()} />
      </Page>
    );
  if (!profile) return <Redirect href="/" />;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.canvas },
      }}
    />
  );
}
