import "react-native-url-polyfill/auto";
import { createClient, processLock, type Session } from "@supabase/supabase-js";
import {
  ImageManipulator,
  SaveFormat,
  type ImageRef,
} from "expo-image-manipulator";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";
import {
  newProfile,
  type AccountStatus,
  type Candidate,
  type City,
  type Interest,
  type Listing,
  type Message,
  type Policies,
  type Profile,
} from "../domain/model";

import {
  AccountUnavailableError,
  interestOutcome,
  rpcFailure,
} from "./live-errors";
import { TrustedPhotoUploadError, uploadTrustedPhoto } from "./photo-upload";
import {
  photoPreparationMessage,
  prepareTrustedPhoto,
  type PhotoPreparationProcessor,
} from "./photo-preparation";
import { newPrivatePhotoNonce, privatePhotoUrl } from "./private-photo";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const mode = process.env.EXPO_PUBLIC_FLATLY_MODE;
export const isDemo = mode === "demo";
// Live Flatly is for phones: no browser origin is approved for photos.
export const webUnsupported =
  Platform.OS === "web" &&
  mode === "live" &&
  process.env.EXPO_PUBLIC_FLATLY_WEB_LIVE !== "1";
const storage =
  Platform.OS === "web"
    ? {
        getItem: (k: string) =>
          typeof window === "undefined"
            ? null
            : window.sessionStorage.getItem(k),
        setItem: (k: string, v: string) => window.sessionStorage.setItem(k, v),
        removeItem: (k: string) => window.sessionStorage.removeItem(k),
      }
    : {
        async getItem(k: string) {
          const count = Number(await SecureStore.getItemAsync(k + ".parts"));
          if (!count) return null;
          const parts = await Promise.all(
            Array.from({ length: count }, (_, i) =>
              SecureStore.getItemAsync(k + "." + i),
            ),
          );
          return parts.every((part) => part !== null) ? parts.join("") : null;
        },
        async setItem(k: string, value: string) {
          const parts = value.match(/[\s\S]{1,450}/g) ?? [];
          const old = Number(await SecureStore.getItemAsync(k + ".parts"));
          for (const [i, part] of parts.entries())
            await SecureStore.setItemAsync(k + "." + i, part);
          await SecureStore.setItemAsync(k + ".parts", String(parts.length));
          for (let i = parts.length; i < old; i++)
            await SecureStore.deleteItemAsync(k + "." + i);
        },
        async removeItem(k: string) {
          const count = Number(await SecureStore.getItemAsync(k + ".parts"));
          await SecureStore.deleteItemAsync(k + ".parts");
          for (let i = 0; i < count; i++)
            await SecureStore.deleteItemAsync(k + "." + i);
        },
      };
export const supabase =
  mode === "live" && url && key && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    ? createClient(url, key, {
        auth: {
          storage,
          lock: processLock,
          detectSessionInUrl: false,
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null;
if (supabase && Platform.OS !== "web") {
  const auth = supabase.auth;
  AppState.addEventListener("change", (state) => {
    if (state === "active") void auth.startAutoRefresh();
    else void auth.stopAutoRefresh();
  });
}
export function client() {
  if (!supabase)
    throw Error("Set Flatly mode and Supabase credentials in the environment.");
  return supabase;
}
let accountUnavailable: (() => void) | undefined;
/** Runs when a request finds the account suspended, deleted or behind on terms. */
export function onAccountUnavailable(listener: () => void) {
  accountUnavailable = listener;
  return () => {
    accountUnavailable = undefined;
  };
}
async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error, status } = await client().rpc(name, args);
  if (error) {
    const failure = rpcFailure(error, status);
    if (
      failure instanceof AccountUnavailableError ||
      failure.message === "Accept the current terms to continue"
    )
      accountUnavailable?.();
    throw failure;
  }
  return data as T;
}
export async function getSession(): Promise<Session | null> {
  const { data, error } = await client().auth.getSession();
  if (error) throw rpcFailure(error, error.status ?? 0);
  return data.session;
}
export async function downloadPhoto(path: string): Promise<string | undefined> {
  const session = await getSession();
  if (!url || !key || !session) return undefined;
  const response = await fetch(
    privatePhotoUrl(url, path, newPrivatePhotoNonce()),
    {
      headers: {
        Authorization: "Bearer " + session.access_token,
        apikey: key,
        "Cache-Control": "no-cache, no-store, max-age=0",
        Pragma: "no-cache",
      },
      cache: "no-store",
    },
  );
  if (!response.ok) return undefined;
  const blob = await response.blob();
  if (
    blob.size > 5_000_000 ||
    !["image/jpeg", "image/png", "image/webp"].includes(blob.type)
  )
    return undefined;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : undefined);
    reader.onerror = () => reject(new Error("Could not read room photo."));
    reader.readAsDataURL(blob);
  });
}
async function withPhoto(item: Candidate): Promise<Candidate> {
  return {
    ...item,
    image: item.image
      ? await downloadPhoto(item.image).catch(() => undefined)
      : undefined,
  };
}
async function withPhotos(item: Candidate): Promise<Candidate> {
  const photos = await Promise.all(
    (item.photos ?? []).map((path) =>
      downloadPhoto(path).catch(() => undefined),
    ),
  );
  const loaded = photos.filter((uri) => uri !== undefined);
  return { ...item, image: loaded[0], photos: loaded };
}
export async function photo(uri: string) {
  let blob: ArrayBuffer;
  try {
    blob = await prepareTrustedPhoto(uri, nativePhotoProcessor);
  } catch (error) {
    throw Error(photoPreparationMessage(error));
  }
  // Image processing can take long enough for an old access token to expire.
  // Obtain the current session only after the upload bytes are ready.
  const session = await getSession();
  if (!session || !url || !key) throw Error("Sign in to upload photos.");
  try {
    return await uploadTrustedPhoto({
      baseUrl: url,
      publishableKey: key,
      accessToken: session.access_token,
      authenticatedUserId: session.user.id,
      bytes: blob,
    });
  } catch (error) {
    throw Error(photoUploadMessage(error));
  }
}

const nativePhotoProcessor: PhotoPreparationProcessor<ImageRef> = {
  // Rendering first applies the platform decoder's orientation before sizing.
  load: async (uri) => ImageManipulator.manipulate(uri).renderAsync(),
  async resize(image, dimensions) {
    const context = ImageManipulator.manipulate(image);
    context.resize(dimensions);
    return context.renderAsync();
  },
  async encodeJpeg(image, quality) {
    const sanitized = await image.saveAsync({
      format: SaveFormat.JPEG,
      compress: quality,
    });
    const response = await fetch(sanitized.uri);
    if (!response.ok) throw Error("Prepared photo could not be read.");
    return response.arrayBuffer();
  },
};

export function photoUploadMessage(error: unknown): string {
  if (error instanceof TrustedPhotoUploadError) {
    if (error.failure === "unauthenticated")
      return "Your session expired. Sign in and try the photo again.";
    if (error.failure === "forbidden")
      return "Only an active Host with a complete profile can upload room photos.";
    if (error.failure === "invalid_image")
      return "The photo couldn’t be processed safely. Choose a different JPEG, PNG, or WebP image.";
    if (error.failure === "too_large")
      return "Choose a photo smaller than 5 MB.";
    if (error.failure === "quota")
      return "This account has reached its room-photo limit.";
    if (error.failure === "timeout")
      return "The photo upload timed out. Check your connection and try again.";
    if (error.failure === "unavailable" || error.failure === "invalid_response")
      return "Couldn’t upload the room photo right now. Try again later.";
  }
  return "Couldn’t upload the room photo. Check your connection and try again.";
}
export const live = {
  account: () => rpc<AccountStatus>("account_status"),
  cities: () => rpc<City[]>("cities"),
  policies: () => rpc<Policies | null>("current_policies"),
  async acceptPolicies(version: string) {
    await rpc("accept_policies", { version });
  },
  async profile() {
    const session = await getSession();
    return (
      (await rpc<Profile | null>("my_profile")) ?? newProfile(session?.user.id)
    );
  },
  async saveProfile(profile: Profile) {
    await rpc("save_profile", { value: profile });
  },
  listing: () => rpc<Listing | null>("my_listing"),
  async saveListing(listing: Listing) {
    await rpc("save_listing", { value: listing });
  },
  async candidates(
    view: "discover" | "saved",
    offset = 0,
    places: string[] = [],
    room?: string,
  ) {
    return Promise.all(
      (
        await rpc<Candidate[]>("browse", {
          mode: view,
          start_at: offset,
          places,
          room_type: room ?? null,
        })
      ).map(withPhoto),
    );
  },
  async candidate(id: string) {
    const item = await rpc<Candidate | null>("candidate", { ref: id });
    return item ? withPhotos(item) : null;
  },
  async act(id: string, action: "save" | "pass" | "interest" | "unsave") {
    interestOutcome(
      await rpc<string | null>("act_on_candidate", { ref: id, action }),
    );
  },
  interests: () => rpc<Interest[]>("list_interests"),
  async decide(id: string, accept: boolean) {
    interestOutcome(
      await rpc<string>("decide_interest", { ref: id, approve: accept }),
    );
  },
  messages: (id: string, before?: string) =>
    rpc<Message[]>("read_messages", { ref: id, before_cursor: before ?? null }),
  async send(id: string, body: string) {
    await rpc("send_message", { ref: id, content: body });
  },
  async block(person: string) {
    await rpc("block_person", { person });
  },
  async report(
    person: string,
    listing: string | null,
    reason: string,
    notes: string,
  ) {
    await rpc("submit_report", { person, listing, reason, notes });
  },
  async signOut() {
    const { error } = await client().auth.signOut();
    if (error)
      throw Error("Couldn’t sign out. Check your connection and try again.");
  },
  async deleteAccount() {
    await rpc("request_deletion");
    // The deletion RPC is authoritative. A revocation network failure must
    // not turn an already accepted deletion into a failed request.
    await client().auth.signOut({ scope: "local" });
  },
};
