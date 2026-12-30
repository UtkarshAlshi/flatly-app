import { Redirect, useRouter } from "expo-router";
import { Image, View, useWindowDimensions } from "react-native";
import { isDemo } from "../src/data/live";
import { useSession } from "../src/data/session";
import { images } from "../src/data/visuals";
import { useCities } from "../src/features/location";
import { AccountGate } from "../src/features/policies";
import { Button, Copy, Icon, Notice, Page, c, styles } from "../src/ui/kit";
import { wordmark } from "../src/ui/typography";
export default function Welcome() {
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { profile, gate, loading, error, reload } = useSession();
  const { cities } = useCities("");

  if (gate) return <AccountGate gate={gate} />;
  if (profile)
    return <Redirect href={profile.complete ? "/discover" : "/onboarding"} />;
  return (
    <Page compact>
      <View style={[styles.row, { paddingTop: 5, flexWrap: "wrap" }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View
            style={{ backgroundColor: c.lime, padding: 9, borderRadius: 12 }}
          >
            <Icon name="home" size={20} />
          </View>
          <Copy kind="sub" style={wordmark}>
            flatly.
          </Copy>
        </View>
        <Copy kind="small">
          {cities.length === 1 ? cities[0].name + ", India" : "India"}
        </Copy>
      </View>
      <View
        style={{
          borderRadius: 24,
          overflow: "hidden",
          height: Math.min(244, Math.max(148, (width - 40) * 0.52)),
          backgroundColor: c.soft,
        }}
      >
        <Image
          source={images.welcome}
          resizeMode="cover"
          accessibilityLabel="Three flatmates laughing together at home"
          style={{ width: "100%", height: "100%" }}
        />
        <View
          style={{
            position: "absolute",
            bottom: 12,
            left: 12,
            maxWidth: "90%",
            borderRadius: 20,
            paddingHorizontal: 10,
            paddingVertical: 6,
            backgroundColor: c.lime,
          }}
        >
          <Copy
            kind="small"
            maxFontSizeMultiplier={2.5}
            style={{ color: c.ink }}
          >
            Good flats. Better flatmates.
          </Copy>
        </View>
      </View>
      <View style={{ gap: 12 }}>
        <Copy kind="hero" accessibilityRole="header">
          Your next flatmate should pass the{" "}
          <Copy kind="inherit" style={{ color: "#476244" }}>
            vibe check.
          </Copy>
        </Copy>
        <Copy>
          Find someone you can actually live with. Match on budget, lifestyle
          and the little things that make a place feel like home.
        </Copy>
      </View>
      {!!error && (
        <>
          <Notice error body={error} />
          <Button title="Retry" onPress={() => void reload()} />
        </>
      )}
      <View style={{ gap: 4 }}>
        <Button
          title="Find my flatmate"
          tone="lime"
          icon="arrow-right"
          disabled={loading}
          onPress={() => router.push("/auth?intent=join")}
        />
        <Button
          title="I already have an account"
          tone="plain"
          disabled={loading}
          onPress={() => router.push("/auth?intent=login")}
        />
      </View>
      {isDemo && (
        <Copy kind="small" style={{ textAlign: "center" }}>
          Demo · fictional people and listings · 18+
        </Copy>
      )}
    </Page>
  );
}
