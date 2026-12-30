import { useCallback, useEffect, useState } from "react";
import { Image, View } from "react-native";
import { useRouter } from "expo-router";
import * as Picker from "expo-image-picker";
import { isDemo, photo, downloadPhoto } from "../../src/data/live";
import {
  addPhotoPath,
  pendingPhotoPath,
  photoPreviewUri,
  removePhotoPath,
  replacePhotoPath,
  resolveListingPhotoUploads,
} from "../../src/data/listing-photos";
import { api, useSession } from "../../src/data/session";
import { images } from "../../src/data/visuals";
import {
  amenities,
  day,
  furnishing,
  isDay,
  newListing,
  type Listing,
  type ListingStatus,
} from "../../src/domain/model";
import { LocationFields, useCities } from "../../src/features/location";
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
  const location = useCities(value.city);
  const [preview, setPreview] = useState<Record<string, string>>({});
  const [photoNotice, setPhotoNotice] = useState("");
  const action = useAction();
  useEffect(() => {
    if (isDemo) return;
    let current = true;
    void Promise.all(
      initial.photos.map(
        async (path) =>
          [path, await downloadPhoto(path).catch(() => undefined)] as const,
      ),
    )
      .then((entries) => {
        if (!current) return;
        const downloaded = entries.flatMap(([path, uri]) =>
          uri ? [[path, uri]] : [],
        );
        setPhotoNotice(
          downloaded.length === entries.length
            ? ""
            : "Some room photos couldn’t be loaded. Check your connection and try again.",
        );
        setPreview((existing) => ({
          ...Object.fromEntries(downloaded),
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
      if (!value.locality) throw Error("Choose the area your room is in.");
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
      const photos = await resolveListingPhotoUploads({
        paths: value.photos,
        previews: preview,
        demo: isDemo,
        upload: photo,
        onUploaded(path, uploaded, uri) {
          // Preserve successful progress if a later photo or listing save fails.
          // A retry then reuses the trusted remote path instead of duplicating it.
          set((old) => ({
            ...old,
            photos: old.photos.map((item) => (item === path ? uploaded : item)),
          }));
          setPreview((old) => {
            const next = { ...old, [uploaded]: uri };
            delete next[path];
            return next;
          });
        },
      });
      await api.saveListing({
        ...value,
        city: location.city,
        photos,
        status,
        expires: status === "active" ? day(30) : value.expires,
      });
      router.replace("/discover");
    });
  const pick = (replaced?: string) =>
    action.run(async () => {
      const result = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        // Preserve the selected pixels; the trusted preparation pipeline owns
        // orientation, resizing and its single controlled JPEG normalization.
        quality: 1,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const path = isDemo
        ? asset.uri
        : pendingPhotoPath(
            `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
          );
      setPreview((old) => ({ ...old, [path]: asset.uri }));
      patch(
        "photos",
        replaced
          ? replacePhotoPath(value.photos, replaced, path)
          : addPhotoPath(value.photos, path),
      );
    });
  const remove = (path: string) => {
    patch("photos", removePhotoPath(value.photos, path));
    setPreview((old) => {
      const next = { ...old };
      delete next[path];
      return next;
    });
  };
  return (
    <Page footer={!!action.error && <Notice error body={action.error} />}>
      <Header
        back
        title={initial.id ? "Manage your room" : "List your room"}
        subtitle={
          (location.city ? location.city + " · " : "") +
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
      <Copy kind="sub">Photos</Copy>
      {!!photoNotice && <Notice error body={photoNotice} />}
      {value.photos.map((path, index) => (
        <View key={path} style={{ gap: 6 }}>
          {!!(photoPreviewUri(path, preview, isDemo) || images[path]) && (
            <Image
              accessibilityLabel={"Room photo " + (index + 1)}
              source={
                images[path] ?? {
                  uri: photoPreviewUri(path, preview, isDemo),
                }
              }
              style={{ height: 120, borderRadius: 16 }}
            />
          )}
          <Button
            title={"Replace photo " + (index + 1)}
            tone="outline"
            disabled={action.busy}
            onPress={() => void pick(path)}
          />
          <Button
            title={"Remove photo " + (index + 1)}
            tone="outline"
            disabled={action.busy}
            onPress={() => remove(path)}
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
      <LocationFields
        source={location}
        selected={value.locality ? [value.locality] : []}
        onCity={(city) => set((old) => ({ ...old, city, locality: "" }))}
        onArea={(area) => patch("locality", area)}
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
      <Button
        title="Publish room"
        tone="lime"
        busy={action.busy}
        onPress={() => void save("active")}
      />
      <Button
        title={
          initial.status === "active"
            ? "Pause listing"
            : initial.status === "paused"
              ? "Save and keep paused"
              : "Save draft"
        }
        tone="outline"
        disabled={action.busy}
        onPress={() =>
          // A paused room keeps its status; it is not demoted to a draft.
          void save(
            initial.status === "active" || initial.status === "paused"
              ? "paused"
              : "draft",
          )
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
  return (
    <Editor initial={load.value ?? newListing(profile.id, profile.city)} />
  );
}
