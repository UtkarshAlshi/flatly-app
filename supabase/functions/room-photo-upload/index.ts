import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import jpeg from "npm:jpeg-js@0.4.4";

import { type JpegCodec } from "../_shared/photo-validation.ts";
import {
  createPhotoUploadHandler,
  type UploadAuthorization,
} from "../_shared/photo-upload-handler.ts";

const bucket = "room-photos";

const jpegCodec: JpegCodec = {
  decode(input) {
    const decoded = jpeg.decode(input, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: 12,
      maxMemoryUsageInMB: 96,
    });
    return {
      width: decoded.width,
      height: decoded.height,
      data: new Uint8Array(decoded.data),
    };
  },
  encode(image, quality) {
    return new Uint8Array(jpeg.encode(image, quality).data);
  },
};

const namedKey = (variable: string, name = "default") => {
  const raw = Deno.env.get(variable);
  if (!raw) return undefined;
  try {
    const keys = JSON.parse(raw) as Record<string, unknown>;
    return typeof keys[name] === "string" ? keys[name] : undefined;
  } catch {
    return undefined;
  }
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const publishableKey =
  namedKey("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY");
const secretKey =
  namedKey("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!supabaseUrl || !publishableKey || !secretKey) {
  throw new Error("room-photo-upload is missing server credentials");
}

const serviceClient = createClient(supabaseUrl, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedOrigins = new Set(
  (Deno.env.get("PHOTO_UPLOAD_ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);

const handler = createPhotoUploadHandler({
  allowedOrigins,
  codec: jpegCodec,
  async authorize(token): Promise<UploadAuthorization> {
    const authorization = `Bearer ${token}`;
    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser(token);
    if (userError || !user) return { allowed: false, status: 401 };

    const [{ data: account }, { data: profile, error: profileError }] =
      await Promise.all([
        userClient.rpc("account_status"),
        userClient.rpc("my_profile"),
      ]);
    if (
      account?.status !== "active" ||
      account.accepted !== true ||
      profileError ||
      !profile ||
      profile.role !== "host" ||
      profile.complete !== true
    ) {
      return { allowed: false, status: 403 };
    }
    return { allowed: true, userId: user.id };
  },
  async reservePhoto(owner, path) {
    const { data, error } = await serviceClient.rpc("reserve_room_photo", {
      account: owner,
      object_path: path,
    });
    if (error) throw error;
    return data === true;
  },
  async reclaimPhotos(owner) {
    const { data, error } = await serviceClient.rpc("claim_unused_photos", {
      account: owner,
    });
    if (error) throw error;
    const paths = data as string[];
    if (!paths.length) return;
    const removal = await serviceClient.storage.from(bucket).remove(paths);
    if (removal.error) throw removal.error;
    const finished = await serviceClient.rpc("finish_photo_removals", {
      paths,
    });
    if (finished.error) throw finished.error;
  },
  async releasePhoto(path) {
    const { error } = await serviceClient.rpc("release_room_photo", {
      object_path: path,
    });
    if (error) throw error;
  },
  async upload(path, bytes) {
    const { error } = await serviceClient.storage
      .from(bucket)
      .upload(path, bytes, {
        contentType: "image/jpeg",
        cacheControl: "0",
        upsert: false,
      });
    if (error) throw error;
  },
  randomUUID: () => crypto.randomUUID(),
});

Deno.serve(handler);
