import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  View,
} from "react-native";
import { isDemo } from "../data/live";
import { api, useSession } from "../data/session";
import { images } from "../data/visuals";
import { formatDay, localities, money, type Candidate } from "../domain/model";
import {
  Button,
  Card,
  Chip,
  Choices,
  Copy,
  Header,
  Icon,
  IconButton,
  Notice,
  Page,
  c,
  styles,
} from "../ui/kit";
import { useAction, useLoad } from "../ui/remote";

export function CandidatePhoto({ item }: { item: Candidate }) {
  const source = item.image && (images[item.image] ?? { uri: item.image });
  return (
    <View
      style={{
        height: 210,
        backgroundColor: c.soft,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {source ? (
        <Image
          source={source}
          resizeMode="cover"
          style={{ width: "100%", height: "100%" }}
          accessibilityLabel={item.listing ? "Room photo" : "Candidate photo"}
        />
      ) : (
        <Icon name={item.listing ? "home" : "user"} size={40} />
      )}
      <View
        style={{
          position: "absolute",
          bottom: 12,
          left: 12,
          borderRadius: 18,
          backgroundColor: c.lime,
          paddingHorizontal: 12,
          paddingVertical: 6,
        }}
      >
        <Copy kind="label">
          {item.fit.conflicts.length
            ? "Needs a closer look"
            : item.fit.score === null
              ? "Limited profile"
              : item.fit.score + "% compatibility"}
        </Copy>
      </View>
    </View>
  );
}
export function Discovery({ saved = false }: { saved?: boolean }) {
  const router = useRouter();
  const { profile } = useSession();
  const [filter, show] = useState(false);
  const [places, select] = useState<string[]>([]);
  const [room, setRoom] = useState("Any");
  const [offset, setOffset] = useState(0);
  const action = useAction();
  const load = useLoad(
    useCallback(
      () =>
        api.candidates(
          saved ? "saved" : "discover",
          offset,
          places,
          room === "Any" ? undefined : room.toLowerCase(),
        ),
      [saved, offset, places, room],
    ),
  );
  const host = profile?.role === "host";
  const visible = load.value ?? [];
  const act = (item: Candidate, op: "save" | "pass" | "interest" | "unsave") =>
    action.run(async () => {
      await api.act(item.id, op);
      await load.refresh();
      if (op === "interest") router.push("/matches");
    });
  return (
    <Page
      tab={!saved}
      refresh={
        <RefreshControl
          refreshing={load.busy && !!load.value}
          onRefresh={() => void load.refresh()}
        />
      }
    >
      {saved ? (
        <Header back title="Saved results" />
      ) : (
        <>
          <View style={styles.row}>
            <Copy kind="label" style={{ color: "#476244" }}>
              ⌖ Pune, India{isDemo ? "  ·  Demo" : ""}
            </Copy>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <IconButton
                name="bookmark"
                label="Saved results"
                onPress={() => router.push("/saved")}
              />
              <IconButton
                name="sliders"
                label="Discovery filters"
                onPress={() => show(!filter)}
              />
            </View>
          </View>
          <Header
            title={host ? "Find your flatmate." : "Find a room that fits."}
            subtitle={
              host
                ? "Meet people whose plans and habits fit your vacancy."
                : "Explore rooms and the people who make them feel like home."
            }
          />
        </>
      )}
      {filter && (
        <Card>
          <Copy kind="sub">Filters</Copy>
          <Copy kind="small">Narrow results by locality and room type.</Copy>
          <Choices
            values={localities}
            current={places}
            onSelect={(place) => {
              setOffset(0);
              select(
                places.includes(place)
                  ? places.filter((x) => x !== place)
                  : [...places, place],
              );
            }}
          />
          <Choices
            values={["Any", "Private", "Shared"]}
            current={room}
            onSelect={(x) => {
              setOffset(0);
              setRoom(x);
            }}
          />
          <Button title="Done" tone="lime" onPress={() => show(false)} />
        </Card>
      )}
      {!!(action.error || load.error) && (
        <>
          <Notice error body={action.error || load.error} />
          <Button
            title="Refresh results"
            tone="outline"
            onPress={() => void load.refresh()}
          />
        </>
      )}
      {load.busy && !load.value && (
        <ActivityIndicator accessibilityLabel="Loading results" color={c.ink} />
      )}
      {!load.busy && !load.error && !visible.length && (
        <Card>
          <Icon name={saved ? "bookmark" : "compass"} size={30} />
          <Copy kind="sub">
            {saved
              ? "Nothing saved yet"
              : host
                ? "No flatmates on this page"
                : "No rooms on this page"}
          </Copy>
          <Copy>
            {saved
              ? "Save a result in Discover to revisit it here."
              : host
                ? "Publish an active room so Flatly can check who fits your listing."
                : "Review your budget, areas, dates and dealbreakers for more results."}
          </Copy>
          <Button
            title={
              saved
                ? "Go to Discover"
                : host
                  ? "Manage your room"
                  : "Edit housing preferences"
            }
            tone="lime"
            onPress={() =>
              router.push(saved ? "/discover" : host ? "/listing" : "/housing")
            }
          />
          {!saved && (
            <Button
              title="Refresh"
              tone="outline"
              onPress={() => void load.refresh()}
            />
          )}
        </Card>
      )}
      {visible.map((item) => (
        <Card key={item.id} style={{ padding: 0, overflow: "hidden", gap: 0 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"View " + (item.listing?.title ?? item.name)}
            onPress={() =>
              router.push({
                pathname: "/candidate/[id]",
                params: { id: item.id },
              })
            }
          >
            <CandidatePhoto item={item} />
          </Pressable>
          <View style={{ padding: 16, gap: 10 }}>
            <View style={styles.row}>
              <Copy kind="sub" style={{ flex: 1 }}>
                {item.listing?.title ?? item.name}
              </Copy>
              <Copy kind="label">{money(item.rent)}</Copy>
            </View>
            <Copy kind="small">
              {item.locality} ·{" "}
              {item.room === "private" ? "Private room" : "Shared room"} ·{" "}
              {formatDay(item.available)}
            </Copy>
            <Copy numberOfLines={2}>
              {item.listing ? item.name + " · " : ""}
              {item.about}
            </Copy>
            <View style={styles.wrap}>
              {item.fit.details.slice(0, 3).map((x) => (
                <Chip key={x.label} label={x.label} />
              ))}
            </View>
            <Button
              title="View compatibility"
              tone="outline"
              icon="bar-chart-2"
              onPress={() =>
                router.push({
                  pathname: "/candidate/[id]",
                  params: { id: item.id },
                })
              }
            />
            <View style={styles.row}>
              <IconButton
                label={saved ? "Remove from saved" : "Save result"}
                name={saved ? "bookmark" : "heart"}
                onPress={() => void act(item, saved ? "unsave" : "save")}
              />
              {!saved && (
                <IconButton
                  label="Pass result"
                  name="x"
                  onPress={() => void act(item, "pass")}
                />
              )}
              <View style={{ flex: 1 }}>
                <Button
                  title="Interested"
                  tone="lime"
                  disabled={!!item.fit.conflicts.length}
                  busy={action.busy}
                  onPress={() => void act(item, "interest")}
                />
              </View>
            </View>
          </View>
        </Card>
      ))}
      {(offset > 0 || (load.value?.length ?? 0) >= 20) && (
        <View style={styles.row}>
          {offset > 0 && (
            <Button
              title="Previous page"
              tone="outline"
              onPress={() => setOffset(Math.max(0, offset - 20))}
            />
          )}{" "}
          {(load.value?.length ?? 0) >= 20 && (
            <Button
              title="Next page"
              tone="outline"
              onPress={() => setOffset(offset + 20)}
            />
          )}
        </View>
      )}
    </Page>
  );
}
