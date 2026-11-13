import { useRouter } from "expo-router";
import { View } from "react-native";
import { isDemo } from "../../../src/data/live";
import { useSession } from "../../../src/data/session";
import { Button, Card, Copy, Header, Icon, Page, c } from "../../../src/ui/kit";
export default function Profile() {
  const { profile } = useSession();
  const router = useRouter();
  if (!profile) return null;
  return (
    <Page tab>
      <Header title="Your profile" subtitle="Make Flatly feel like home." />
      <Card style={{ backgroundColor: c.soft }}>
        <View
          style={{
            height: 44,
            width: 44,
            borderRadius: 16,
            backgroundColor: c.lime,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="user" />
        </View>
        <Copy kind="sub">{profile.name}</Copy>
        <Copy>
          {profile.role === "host"
            ? "Looking for a flatmate"
            : "Looking for a room"}{" "}
          · Pune{isDemo ? " · Demo" : ""}
        </Copy>
      </Card>
      <Button
        title="Housing profile"
        tone="outline"
        icon="map-pin"
        onPress={() => router.push("/housing")}
      />
      <Button
        title="Living preferences"
        tone="outline"
        icon="sliders"
        onPress={() => router.push("/preferences")}
      />
      {profile.role === "host" && (
        <Button
          title="Manage your room"
          tone="outline"
          icon="home"
          onPress={() => router.push("/listing")}
        />
      )}
      <Button
        title="Saved results"
        tone="outline"
        icon="bookmark"
        onPress={() => router.push("/saved")}
      />
      <Button
        title="Account and privacy"
        tone="outline"
        icon="shield"
        onPress={() => router.push("/settings")}
      />
    </Page>
  );
}
