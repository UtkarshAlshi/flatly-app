import { createClient } from "npm:@supabase/supabase-js@2.119.0";

import {
  createPhotoDownloadHandler,
  type DownloadAuthorization,
} from "../_shared/photo-download-handler.ts";

const bucket = "room-photos";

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
  throw new Error("room-photo-download is missing server credentials");
}

const serviceClient = createClient(supabaseUrl, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// Shares the upload function's browser allowlist: web stays unsupported until
// an exact HTTPS origin is approved for both.
const allowedOrigins = new Set(
  (Deno.env.get("PHOTO_UPLOAD_ALLOWED_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);

const handler = createPhotoDownloadHandler({
  allowedOrigins,
  async authorize(token, path): Promise<DownloadAuthorization> {
    const userClient = createClient(supabaseUrl, publishableKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser(token);
    if (userError || !user) return "unauthenticated";
    // Evaluated as the caller on every request: no cached decision.
    const { data, error } = await userClient.rpc("can_read_room_photo", {
      object_path: path,
    });
    // 42501 is a suspended or deleted account.
    if (error) {
      if (error.code === "42501") return "denied";
      throw error;
    }
    return data === true ? "allowed" : "denied";
  },
  async download(path) {
    const { data, error } = await serviceClient.storage
      .from(bucket)
      .download(path);
    if (error) {
      const status = Number(
        (error as { status?: unknown; statusCode?: unknown }).status ??
          (error as { statusCode?: unknown }).statusCode,
      );
      if (status === 400 || status === 404) return null;
      throw error;
    }
    return { bytes: new Uint8Array(await data.arrayBuffer()) };
  },
});

Deno.serve(handler);
