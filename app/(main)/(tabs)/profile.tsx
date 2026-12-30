import { useRouter } from "expo-router";
import { View } from "react-native";
import { isDemo } from "../../../src/data/live";
import { useSession } from "../../../src/data/session";
import { money } from "../../../src/domain/model";
import {
  Button,
  Card,
  Chip,
  Copy,
  Header,
  Page,
  c,
  styles,
} from "../../../src/ui/kit";
export default function Profile() {
  const { profile } = useSession();
  const router = useRouter();
  if (!profile) return null;
  const initial =
    Array.from(profile.name.trim())[0]?.toLocaleUpperCase() || "F";
  return (
    <Page tab>
      <Header title="Your profile" />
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
          <Copy kind="sub">{initial}</Copy>
        </View>
        <Copy kind="sub">{profile.name}</Copy>
        <Copy>
          {profile.role === "host"
            ? "Looking for a flatmate"
            : "Looking for a room"}{" "}
          · {profile.city}
          {isDemo ? " · Demo" : ""}
        </Copy>
        {!!profile.about && <Copy>{profile.about}</Copy>}
        {profile.role === "seeker" && (
          <View style={styles.wrap}>
            {profile.localities.map((place) => (
              <Chip key={place} label={place} />
            ))}
            <Chip label={"Up to " + money(profile.budget) + " / month"} />
            <Chip
              label={
                profile.room === "private" ? "Private room" : "Shared room"
              }
            />
          </View>
        )}
      </Card>
      <Copy kind="sub">Your search</Copy>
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
