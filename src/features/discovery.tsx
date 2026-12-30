import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  View,
  useWindowDimensions,
} from "react-native";
import { demo } from "../data/demo";
import { isDemo } from "../data/live";
import { api, useSession } from "../data/session";
import { images } from "../data/visuals";
import { day, money, startDay, type Candidate } from "../domain/model";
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
import { compatibilitySummary } from "./compatibility-summary";
import { useAction, useLoad } from "../ui/remote";

export function CandidatePhoto({
  item,
  showCompatibility = true,
}: {
  item: Candidate;
  showCompatibility?: boolean;
}) {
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
      {showCompatibility && (
        <View
          style={{
            position: "absolute",
            bottom: 12,
            left: 12,
            right: 12,
            alignItems: "flex-start",
          }}
        >
          <View
            style={{
              borderRadius: 18,
              backgroundColor: c.lime,
              paddingHorizontal: 12,
              paddingVertical: 6,
            }}
          >
            {/* Larger text would not fit on the photo. */}
            <Copy kind="label" maxFontSizeMultiplier={2.5}>
              {compatibilitySummary(item.fit, isDemo).estimate}
            </Copy>
          </View>
        </View>
      )}
    </View>
  );
}
export function Discovery({ saved = false }: { saved?: boolean }) {
  const router = useRouter();
  const { profile } = useSession();
  const [filter, show] = useState(false);
  const [picked, select] = useState<string[]>([]);
  // Discover never leaves the saved areas, so only those can narrow it. A pick
  // stops counting when its area or city is changed in the housing profile.
  const areas = profile?.role === "seeker" ? profile.localities : undefined;
  const places = useMemo(
    () => picked.filter((place) => areas?.includes(place)),
    [picked, areas],
  );
  const { fontScale } = useWindowDimensions();
  const [room, setRoom] = useState("Any");
  const [offset, setOffset] = useState(0);
  const action = useAction();
  const { reconnected } = action;
  const load = useLoad(
    useCallback(async () => {
      const view = saved ? "saved" : "discover";
      const roomType = room === "Any" ? undefined : room.toLowerCase();
      if (isDemo) return demo.search(view, offset, places, roomType);
      const items = await api.candidates(view, offset, places, roomType);
      reconnected();
      return { items, exclusions: undefined, available: undefined };
    }, [saved, offset, places, room, reconnected]),
  );
  const host = profile?.role === "host";
  const visible = load.value?.items ?? [];
  // A host’s results are all for their room, whose city is its own.
  const city = (host && visible[0]?.city) || profile?.city;
  const exclusions = load.value?.exclusions;
  const [feedback, setFeedback] = useState("");
  const clearFilters = () => {
    select([]);
    setRoom("Any");
    setOffset(0);
  };
  const act = (item: Candidate, op: "save" | "pass" | "interest" | "unsave") =>
    action.run(async () => {
      await api.act(item.id, op);
      await load.refresh();
      if (op === "interest") router.push("/matches");
      setFeedback(op === "save" ? "Saved. Find it under Saved results." : "");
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
      footer={!!action.error && <Notice error body={action.error} />}
    >
      {saved ? (
        <Header back title="Saved results" />
      ) : (
        <>
          <View style={styles.row}>
            <Copy kind="label" style={{ color: "#476244", flexShrink: 1 }}>
              ⌖ {city}, India
              {isDemo ? "  ·  Demo" : ""}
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
          <Copy kind="small">
            These filters narrow the rooms that fit your housing profile.
          </Copy>
          {areas && areas.length > 1 && (
            <>
              <Copy kind="label">Your areas</Copy>
              <Choices
                values={areas}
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
            </>
          )}
          <Copy kind="label">Room type</Copy>
          <Choices
            values={["Any", "Private", "Shared"]}
            current={room}
            onSelect={(x) => {
              setOffset(0);
              setRoom(x);
            }}
          />
          <Button title="Done" tone="lime" onPress={() => show(false)} />
          {(places.length > 0 || room !== "Any") && (
            <Button
              title="Clear Discover filters"
              tone="plain"
              onPress={clearFilters}
            />
          )}
        </Card>
      )}
      {!!load.error && (
        <>
          <Notice error body={load.error} />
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
      {!!feedback && <Notice body={feedback} />}
      {!saved && profile?.role === "seeker" && profile.moveUntil < day() && (
        <Card>
          <Copy>
            Your latest move-in date has passed. Update your dates to see rooms
            that fit.
          </Copy>
          <Button
            title="Update move-in dates"
            tone="outline"
            onPress={() => router.push("/housing")}
          />
        </Card>
      )}
      {!load.busy && !load.error && !visible.length && (
        <Card>
          <Icon name={saved ? "bookmark" : "compass"} size={30} />
          <Copy kind="sub">
            {saved
              ? "Nothing saved yet"
              : offset > 0
                ? "You’re at the end of the results"
                : load.value?.available === 0
                  ? host
                    ? "No flatmates available"
                    : "No rooms available"
                  : host
                    ? "No flatmates match this search"
                    : "No rooms match this search"}
          </Copy>
          {saved ? (
            <>
              <Copy>Save a result in Discover to revisit it here.</Copy>
              <Button
                title="Go to Discover"
                tone="lime"
                onPress={() => router.push("/discover")}
              />
            </>
          ) : offset > 0 ? (
            <Button
              title="Back to first page"
              tone="lime"
              onPress={() => setOffset(0)}
            />
          ) : (
            <>
              {!!exclusions?.housing && (
                <Copy>
                  {host
                    ? "Some demo flatmates’ housing requirements don’t fit your listing."
                    : "Your saved areas, budget, dates or room requirements exclude some demo rooms."}
                </Copy>
              )}
              {!!exclusions?.filters && (
                <Copy>
                  Discover filters hide some results that fit your housing
                  requirements.
                </Copy>
              )}
              {!!exclusions?.lifestyle && (
                <>
                  <Copy>
                    Some results are excluded by lifestyle dealbreakers. You can
                    review your own expectations in Living preferences.
                  </Copy>
                  <Button
                    title="Review living preferences"
                    tone="outline"
                    onPress={() => router.push("/preferences")}
                  />
                </>
              )}
              {!!exclusions?.passed && (
                <>
                  <Copy>
                    Some matching results were passed earlier in this demo.
                  </Copy>
                  <Button
                    title="Restore passed demo results"
                    tone="outline"
                    busy={action.busy}
                    onPress={() =>
                      void action.run(async () => {
                        await demo.restorePassed();
                        await load.refresh();
                      })
                    }
                  />
                </>
              )}
              {!!exclusions?.contacted && (
                <>
                  <Copy>Some results already have an interest or match.</Copy>
                  <Button
                    title="Open Matches"
                    tone="outline"
                    onPress={() => router.push("/matches")}
                  />
                </>
              )}
              {load.value?.available === 0 && (
                <Copy>
                  {host
                    ? "An active listing is needed to discover demo flatmates. If yours is active, there are no demo flatmates available right now."
                    : "There are no available demo rooms to compare right now. Check your discovery visibility under Account and privacy."}
                </Copy>
              )}
              {(places.length > 0 || room !== "Any") && (
                <Button
                  title="Clear Discover filters"
                  tone="outline"
                  onPress={clearFilters}
                />
              )}
              {!exclusions && (
                <Copy>
                  {host
                    ? "Check that your listing is active and review your Discover filters."
                    : "Review your saved housing requirements or clear your Discover filters."}
                </Copy>
              )}
              {(host || !exclusions || exclusions.housing > 0) && (
                <Button
                  title={host ? "Manage your room" : "Edit housing profile"}
                  tone="lime"
                  onPress={() => router.push(host ? "/listing" : "/housing")}
                />
              )}
              {load.value?.available === 0 && !host && (
                <Button
                  title="Account and privacy"
                  tone="outline"
                  onPress={() => router.push("/settings")}
                />
              )}
            </>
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
            <View style={[styles.row, { flexWrap: "wrap" }]}>
              <Copy
                kind="sub"
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  // Below this width the price moves to its own line.
                  flexBasis: 100 * fontScale,
                  maxWidth: "100%",
                }}
              >
                {item.listing?.title ?? item.name}
              </Copy>
              <Copy kind="label">{money(item.rent)}</Copy>
            </View>
            <Copy kind="small">
              {item.locality}
              {item.city === profile?.city ? "" : ", " + item.city} ·{" "}
              {item.room === "private" ? "Private room" : "Shared room"} ·{" "}
              {startDay(
                item.available,
                item.listing ? "Available now" : "Ready to move",
              )}
            </Copy>
            {!!(item.listing || item.about) && (
              <Copy numberOfLines={2}>
                {[item.listing && item.name, item.about]
                  .filter(Boolean)
                  .join(" · ")}
              </Copy>
            )}
            {item.fit.details.length > 0 && (
              <View style={styles.wrap}>
                {item.fit.details.slice(0, 3).map((x) => (
                  <Chip key={x.label} label={x.label} />
                ))}
              </View>
            )}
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
      {(offset > 0 || visible.length >= 20) && (
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          {offset > 0 && (
            <Button
              title="Previous page"
              tone="outline"
              onPress={() => setOffset(Math.max(0, offset - 20))}
            />
          )}
          {visible.length >= 20 && (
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
