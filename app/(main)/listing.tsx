import { useCallback, useEffect, useState } from "react";
import { Image, View } from "react-native";
import { useRouter } from "expo-router";
import * as Picker from "expo-image-picker";
import { isDemo, photo, signPhoto } from "../../src/data/live";
import { api, useSession } from "../../src/data/session";
import { images } from "../../src/data/visuals";
import {
  amenities,
  day,
  furnishing,
  isDay,
  localities,
  newListing,
  type Listing,
  type ListingStatus,
} from "../../src/domain/model";
import { integer, toggle } from "../../src/features/profile-form";
import {
  Button,
  Choices,
  Copy,
  Field,
  Header,
  Notice,
  Page,
} from "../../src/ui/kit";
import { useAction, useLoad } from "../../src/ui/remote";
function Editor({ initial }: { initial: Listing }) {
  const router = useRouter();
  const [value, set] = useState(initial);
  const [preview, setPreview] = useState<Record<string, string>>({});
  const action = useAction();
  useEffect(() => {
    if (isDemo) return;
    let current = true;
    void Promise.all(
      initial.photos.map(
        async (path) => [path, await signPhoto(path)] as const,
      ),
    )
      .then((entries) => {
        if (!current) return;
        const signed = entries.flatMap(([path, uri]) =>
          uri ? [[path, uri]] : [],
        );
        setPreview((existing) => ({
          ...Object.fromEntries(signed),
          ...existing,
        }));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [initial.photos]);
  function patch<K extends keyof Listing>(key: K, next: Listing[K]) {
    set((old) => ({ ...old, [key]: next }));
  }
  const save = (status: ListingStatus) =>
    action.run(async () => {
      if (
        !value.title.trim() ||
        value.rent < 1000 ||
        value.rent > 1000000 ||
        value.deposit > 5000000 ||
        value.occupancy < 1 ||
        value.occupancy > 12 ||
        !isDay(value.available)
      )
        throw Error("Check your title, rent, deposit, occupancy and date.");
      const photos = [];
      for (const path of value.photos) {
        const uri = preview[path];
        if (isDemo || !uri || !path.startsWith("local:")) {
          photos.push(path);
          continue;
        }
        const uploaded = await photo(uri, path.split(":")[1]);
        set((old) => ({
          ...old,
          photos: old.photos.map((item) => (item === path ? uploaded : item)),
        }));
        setPreview((old) => ({ ...old, [uploaded]: uri }));
        photos.push(uploaded);
      }
      await api.saveListing({
        ...value,
        photos,
        status,
        expires: status === "active" ? day(30) : value.expires,
      });
      router.replace("/discover");
    });
  const pick = () =>
    action.run(async () => {
      const result = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.75,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const mime = asset.mimeType ?? "image/jpeg";
      const path = isDemo ? asset.uri : "local:" + mime + ":" + Date.now();
      setPreview((old) => ({ ...old, [path]: asset.uri }));
      patch("photos", [...value.photos, path]);
    });
  return (
    <Page>
      <Header
        back
        title={initial.id ? "Manage your room" : "List your room"}
        subtitle={
          "Pune · " +
          value.status +
          " · Active listings refresh for 30 days when published."
        }
      />
      <Field
        label="Listing title"
        value={value.title}
        maxLength={70}
        onChangeText={(text) => patch("title", text)}
      />
      <Copy kind="label">Locality</Copy>
      <Choices
        values={localities}
        current={value.locality}
        onSelect={(text) => patch("locality", text)}
      />
      <Field
        label="Monthly rent (₹)"
        keyboardType="number-pad"
        value={String(value.rent || "")}
        onChangeText={(text) => patch("rent", integer(text))}
      />
      <Field
        label="Security deposit (₹)"
        keyboardType="number-pad"
        value={String(value.deposit || "")}
        onChangeText={(text) => patch("deposit", integer(text))}
      />
      <Field
        label="Total household occupancy"
        keyboardType="number-pad"
        value={String(value.occupancy || "")}
        onChangeText={(text) => patch("occupancy", integer(text))}
      />
      <Copy kind="label">Room type</Copy>
      <Choices
        values={["private", "shared"]}
        current={value.room}
        onSelect={(x) => patch("room", x === "shared" ? "shared" : "private")}
      />
      <Copy kind="label">Furnishing</Copy>
      <Choices
        values={furnishing.slice(1)}
        current={value.furnishing}
        onSelect={(text) => patch("furnishing", text)}
      />
      <Field
        label="Available from (YYYY-MM-DD)"
        value={value.available}
        maxLength={10}
        onChangeText={(text) => patch("available", text)}
      />
      <Copy kind="label">Amenities</Copy>
      <Choices
        values={amenities}
        current={value.amenities}
        onSelect={(text) => patch("amenities", toggle(value.amenities, text))}
      />
      <Field
        label="Describe your room (avoid exact addresses)"
        value={value.about}
        maxLength={1000}
        multiline
        onChangeText={(text) => patch("about", text)}
      />
      <Field
        label="House rules"
        value={value.rules}
        maxLength={500}
        multiline
        onChangeText={(text) => patch("rules", text)}
      />
      <Copy kind="sub">Photos</Copy>
      {value.photos.map((path, index) => (
        <View key={path} style={{ gap: 6 }}>
          {!!(preview[path] || images[path] || isDemo) && (
            <Image
              accessibilityLabel={"Room photo " + (index + 1)}
              source={images[path] ?? { uri: preview[path] ?? path }}
              style={{ height: 120, borderRadius: 16 }}
            />
          )}
          <Button
            title={"Remove photo " + (index + 1)}
            tone="outline"
            onPress={() =>
              patch(
                "photos",
                value.photos.filter((x) => x !== path),
              )
            }
          />
        </View>
      ))}
      <Button
        title="Add a photo"
        icon="image"
        tone="outline"
        disabled={action.busy || value.photos.length >= 4}
        onPress={() => void pick()}
      />
      {!!action.error && <Notice error body={action.error} />}
      <Button
        title="Publish room"
        tone="lime"
        busy={action.busy}
        onPress={() => void save("active")}
      />
      <Button
        title={initial.status === "active" ? "Pause listing" : "Save draft"}
        tone="outline"
        disabled={action.busy}
        onPress={() =>
          void save(initial.status === "active" ? "paused" : "draft")
        }
      />
      {!!initial.id && (
        <Button
          title="Mark as filled"
          tone="plain"
          disabled={action.busy}
          onPress={() => void save("filled")}
        />
      )}
    </Page>
  );
}
export default function ListingEditor() {
  const { profile } = useSession();
  const load = useLoad(useCallback(() => api.listing(), []));
  if (profile?.role !== "host")
    return (
      <Page>
        <Header back title="Your room" />
        <Notice body="Choose “I have a room” in your housing profile to manage a listing." />
      </Page>
    );
  if (load.value === undefined)
    return (
      <Page>
        <Header back title="Your room" />
        <Notice error={!!load.error} body={load.error || "Loading room…"} />
        {!!load.error && (
          <Button title="Retry" onPress={() => void load.refresh()} />
        )}
      </Page>
    );
  return <Editor initial={load.value ?? newListing(profile.id)} />;
}
