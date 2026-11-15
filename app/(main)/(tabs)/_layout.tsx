import { Redirect, Tabs } from "expo-router";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "../../../src/data/session";
import { Icon, c, pageWidth } from "../../../src/ui/kit";
export default function TabLayout() {
  const { profile } = useSession();
  const { fontScale } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  if (!profile?.complete) return <Redirect href="/onboarding" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: c.ink,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelPosition: Platform.OS === "web" ? "below-icon" : undefined,
        tabBarStyle: {
          backgroundColor: c.white,
          borderTopColor: c.line,
          ...(Platform.OS === "web"
            ? { width: "100%", maxWidth: pageWidth, alignSelf: "center" }
            : {}),
          height: Math.max(56, 40 + Math.ceil(16 * fontScale)) + bottom,
        },
        tabBarLabelStyle: { fontFamily: "Jakarta", fontSize: 11 },
      }}
    >
      <Tabs.Screen
        name="discover"
        options={{
          title: "Discover",
          tabBarIcon: ({ color }) => <Icon name="compass" color={color} />,
        }}
      />
      <Tabs.Screen
        name="matches"
        options={{
          title: "Matches",
          tabBarIcon: ({ color }) => (
            <Icon name="message-circle" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color }) => <Icon name="user" color={color} />,
        }}
      />
    </Tabs>
  );
}
