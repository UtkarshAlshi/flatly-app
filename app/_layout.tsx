import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { PlusJakartaSans_800ExtraBold } from "@expo-google-fonts/plus-jakarta-sans/800ExtraBold";
import { webUnsupported } from "../src/data/live";
import { SessionProvider } from "../src/data/session";
import { Header, Page, c } from "../src/ui/kit";
export default function Layout() {
  const [ready, error] = useFonts({
    Inter: Inter_400Regular,
    Jakarta: PlusJakartaSans_700Bold,
    JakartaExtra: PlusJakartaSans_800ExtraBold,
  });
  if (!ready && !error) return null;
  if (webUnsupported)
    return (
      <Page>
        <Header
          title="Flatly is on phones"
          subtitle="Open the Flatly app on your phone to find a room or a flatmate."
        />
      </Page>
    );
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.canvas },
          animation: "default",
        }}
      />
    </SessionProvider>
  );
}
