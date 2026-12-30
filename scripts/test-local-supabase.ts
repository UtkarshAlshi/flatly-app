import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { uploadTrustedPhoto } from "../src/data/photo-upload";
import {
  newPrivatePhotoNonce,
  privatePhotoUrl,
} from "../src/data/private-photo";
import {
  day,
  newListing,
  type Candidate,
  type Interest,
  type Message,
  type Profile,
} from "../src/domain/model";
import { assertSamePhoto } from "./same-photo";
import { fixtureProfile } from "./staging-fixtures";

const url = process.env.FLATLY_SUPABASE_URL ?? "http://127.0.0.1:54321";
const mail = process.env.FLATLY_MAILPIT_URL ?? "http://127.0.0.1:54324";
const publishable = process.env.FLATLY_SUPABASE_PUBLISHABLE_KEY;
const adminKey = process.env.FLATLY_SUPABASE_ADMIN_KEY;
for (const endpoint of [url, mail]) {
  const parsed = new URL(endpoint);
  assert.ok(
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname),
    "Use a dedicated loopback Supabase stack.",
  );
  assert.ok(["http:", "https:"].includes(parsed.protocol));
}
assert.ok(
  publishable?.startsWith("sb_publishable_"),
  "Set the local publishable key.",
);
assert.ok(adminKey, "Set the local operator key.");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, adminKey, options);
const makeClient = () => createClient(url, publishable, options);
const run = randomUUID();
const accounts: { client: SupabaseClient; id: string }[] = [];

function value<T extends { data: unknown; error: { message: string } | null }>(
  result: T,
  step: string,
): T["data"] {
  assert.equal(result.error, null, `${step}: ${result.error?.message ?? ""}`);
  return result.data;
}

async function rpc<T>(client: SupabaseClient, fn: string, params?: object) {
  return value(await client.rpc(fn, params), fn) as T;
}

async function login(role: string) {
  const email = `flatly-${role}-${run}@example.test`;
  const client = makeClient();
  value(await client.auth.signInWithOtp({ email }), "request OTP");
  for (let tries = 0; tries < 25; tries++) {
    const response = await fetch(
      `${mail}/api/v1/search?query=${encodeURIComponent("to:" + email)}`,
    );
    assert.ok(response.ok, "Mailpit search must be reachable");
    const search = (await response.json()) as { messages?: { ID: string }[] };
    if (search.messages?.length) {
      const message = await fetch(
        `${mail}/api/v1/message/${search.messages[0].ID}`,
      );
      assert.ok(message.ok);
      const body = (await message.json()) as { Text?: string; HTML?: string };
      const token =
        (body.Text ?? "").match(/\b\d{6}\b/)?.[0] ??
        (body.HTML ?? "").match(/<strong>\s*(\d{6})\s*<\/strong>/)?.[1];
      assert.ok(token, "OTP email must contain a six-digit code");
      const auth = value(
        await client.auth.verifyOtp({ email, token, type: "email" }),
        "verify OTP",
      );
      assert.ok(auth.user && auth.session);
      const account = { client, id: auth.user.id };
      accounts.push(account);
      return account;
    }
    await delay(400);
  }
  throw Error("No OTP received by Mailpit.");
}

async function runVerification() {
  assert.deepEqual(
    await rpc(admin, "deletion_queue"),
    [],
    "Use an empty dedicated local purge queue.",
  );
  const seeker = await login("seeker");
  const host = await login("host");
  const unrelated = await login("unrelated");
  const anonymous = makeClient();
  assert.ok((await anonymous.rpc("browse", { mode: "discover" })).error);
  await rpc(seeker.client, "save_profile", {
    value: fixtureProfile("QA seeker", "seeker"),
  });
  await rpc(host.client, "save_profile", {
    value: fixtureProfile("QA host", "host"),
  });
  await rpc(unrelated.client, "save_profile", {
    value: fixtureProfile("QA unrelated", "seeker", 1000),
  });
  const refresh = value(await seeker.client.auth.refreshSession(), "refresh");
  assert.equal(refresh.session?.user.id, seeker.id);
  assert.equal((await rpc<Profile>(seeker.client, "my_profile")).id, seeker.id);

  const image = await readFile(new URL("../assets/baner.jpg", import.meta.url));
  const upload = {
    contentType: "image/jpeg",
    cacheControl: "0",
    upsert: false,
  };
  const photos = (client: SupabaseClient) => client.storage.from("room-photos");
  assert.ok(
    (
      await photos(seeker.client).upload(
        `${seeker.id}/${run}.jpg`,
        image,
        upload,
      )
    ).error,
  );
  assert.ok(
    (await photos(host.client).upload(`${seeker.id}/${run}.jpg`, image, upload))
      .error,
  );
  assert.ok(
    (await photos(host.client).upload(`${host.id}/${run}.jpg`, image, upload))
      .error,
    "a host cannot upload around the photo function",
  );
  const sendPhoto = async (account: typeof host) => {
    const { session } = value(
      await account.client.auth.getSession(),
      "upload session",
    );
    return uploadTrustedPhoto({
      baseUrl: url,
      publishableKey: publishable!,
      accessToken: session!.access_token,
      authenticatedUserId: account.id,
      bytes: new Uint8Array(image).buffer,
    });
  };
  await assert.rejects(sendPhoto(seeker));
  const photoPath = await sendPhoto(host);
  await rpc(host.client, "save_listing", {
    value: {
      ...newListing(host.id, "Pune"),
      locality: "Baner",
      title: "QA room",
      status: "active",
      available: day(),
      photos: [photoPath],
    },
  });
  const listing = await rpc<{ id: string; owner: string }>(
    host.client,
    "my_listing",
  );
  assert.equal(listing.owner, host.id);
  assert.equal(await rpc(seeker.client, "my_listing"), null);
  assert.equal(
    await rpc(unrelated.client, "candidate", { ref: listing.id }),
    null,
  );
  assert.deepEqual(
    await rpc(unrelated.client, "browse", { mode: "discover" }),
    [],
  );
  const candidate = await rpc<Candidate>(seeker.client, "candidate", {
    ref: listing.id,
  });
  assert.equal(candidate.fit.score, null);
  assert.equal(candidate.fit.band, "aligned");
  assert.ok(!JSON.stringify(candidate.fit).includes("Smoking indoors"));
  async function getPhoto(client: SupabaseClient, direct = false) {
    const { session } = value(await client.auth.getSession(), "photo session");
    return fetch(
      direct
        ? `${url}/storage/v1/object/authenticated/room-photos/${photoPath}`
        : privatePhotoUrl(url, photoPath, newPrivatePhotoNonce()),
      {
        headers: session
          ? {
              apikey: publishable!,
              Authorization: `Bearer ${session.access_token}`,
            }
          : { apikey: publishable! },
        cache: "no-store",
      },
    );
  }
  const downloaded = await getPhoto(seeker.client);
  assert.ok(downloaded.ok, "seeker photo download");
  assert.equal(downloaded.headers.get("content-type"), "image/jpeg");
  assert.match(downloaded.headers.get("cache-control") ?? "", /no-store/);
  assertSamePhoto(new Uint8Array(await downloaded.arrayBuffer()), image);
  // Nobody can fetch a photo directly, so no stored copy can outlive a block.
  for (const { client } of [seeker, host, unrelated])
    assert.ok(!(await getPhoto(client, true)).ok, "direct photo download");
  assert.ok((await getPhoto(host.client)).ok, "host photo download");
  assert.ok(!(await getPhoto(anonymous)).ok);
  assert.ok(!(await getPhoto(unrelated.client)).ok);
  const listed = await photos(seeker.client).list(host.id);
  assert.ok(listed.error || listed.data.length === 0);
  assert.ok(
    (await photos(seeker.client).createSignedUrl(photoPath, 120)).error,
  );
  assert.ok((await photos(host.client).createSignedUrl(photoPath, 120)).error);

  await rpc(seeker.client, "act_on_candidate", {
    ref: listing.id,
    action: "interest",
  });
  const [request] = await rpc<Interest[]>(host.client, "list_interests");
  assert.equal(request.status, "pending");
  assert.equal(request.incoming, true);
  assert.equal(request.conversation, null);
  assert.ok(
    (
      await seeker.client.rpc("send_message", {
        ref: request.id,
        content: "Before consent",
      })
    ).error,
  );
  assert.ok(
    (
      await unrelated.client.rpc("decide_interest", {
        ref: request.id,
        approve: true,
      })
    ).error,
  );
  await rpc(host.client, "decide_interest", { ref: request.id, approve: true });
  assert.ok(
    (await unrelated.client.rpc("read_messages", { ref: request.id })).error,
  );
  assert.ok(
    (
      await unrelated.client.rpc("send_message", {
        ref: request.id,
        content: "Unrelated",
      })
    ).error,
  );
  await rpc(host.client, "send_message", {
    ref: request.id,
    content: "First fixture message",
  });
  assert.equal(
    (await rpc<Interest[]>(seeker.client, "list_interests"))[0].unread,
    true,
  );
  const [message] = await rpc<Message[]>(seeker.client, "read_messages", {
    ref: request.id,
  });
  assert.equal(message.body, "First fixture message");
  assert.deepEqual(
    await rpc(seeker.client, "read_messages", {
      ref: request.id,
      before_cursor: message.cursor,
    }),
    [],
  );
  assert.equal(
    (await rpc<Interest[]>(seeker.client, "list_interests"))[0].unread,
    false,
  );

  await rpc(seeker.client, "submit_report", {
    person: host.id,
    listing: listing.id,
    reason: "Misleading listing",
    notes: "Fixture only",
  });
  assert.ok((await seeker.client.rpc("moderation_queue")).error);
  const reports = await rpc<{ id: string; target: string }[]>(
    admin,
    "moderation_queue",
  );
  const report = reports.find((item) => item.target === host.id);
  assert.ok(report);
  await rpc(seeker.client, "block_person", { person: host.id });
  assert.equal(
    await rpc(seeker.client, "candidate", { ref: listing.id }),
    null,
  );
  assert.equal((await getPhoto(seeker.client)).status, 404, "blocked photo");
  assert.ok(!(await getPhoto(seeker.client, true)).ok, "blocked direct photo");
  assert.ok(
    (await host.client.rpc("read_messages", { ref: request.id })).error,
  );
  await rpc(admin, "review_report", {
    ref: report.id,
    decision: "suspend",
    operator: "local-verification",
  });
  assert.ok((await host.client.rpc("my_profile")).error);
  await rpc(host.client, "request_deletion");
  await rpc(host.client, "request_deletion");
  assert.deepEqual(await rpc(admin, "deletion_queue"), [host.id]);
  execFileSync(process.execPath, ["scripts/purge-deleted.mjs"], {
    env: {
      ...process.env,
      FLATLY_SUPABASE_URL: url,
      FLATLY_SUPABASE_ADMIN_KEY: adminKey,
    },
    stdio: "inherit",
  });
  assert.equal(
    (await admin.auth.admin.getUserById(host.id)).error?.status,
    404,
  );
  assert.deepEqual(
    value(await photos(admin).list(host.id), "verify deleted media"),
    [],
  );
  assert.ok((await host.client.rpc("my_profile")).error);

  assert.equal((await seeker.client.auth.signOut()).error, null, "sign out");
  assert.equal(
    value(await seeker.client.auth.getSession(), "signed-out session").session,
    null,
  );
  assert.ok((await seeker.client.rpc("my_profile")).error);
  console.log(
    "Passed real local Supabase Auth/Mailpit, PostgREST and Storage fixture checks.",
  );
}

runVerification()
  .catch((err: unknown) => {
    // Print the stack without inspection of request, token, OTP or response objects.
    if (err instanceof Error) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const { id } of accounts) {
      try {
        const files = value(
          await admin.storage.from("room-photos").list(id),
          "list fixture photos",
        );
        if (files?.length)
          value(
            await admin.storage
              .from("room-photos")
              .remove(files.map((file) => id + "/" + file.name)),
            "remove fixture photos",
          );
        const { error } = await admin.auth.admin.deleteUser(id);
        if (error && error.code !== "user_not_found") throw error;
      } catch {
        console.error(
          "Fixture cleanup failed. Follow the dedicated local teardown instructions.",
        );
        process.exitCode = 1;
      }
    }
  });
