import { createClient } from "@supabase/supabase-js";

const url = process.env.FLATLY_SUPABASE_URL;
const secret = process.env.FLATLY_SUPABASE_ADMIN_KEY;
if (!url || !secret)
  throw Error("Set the operator-only Supabase URL and admin key.");
const client = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

const accounts = checked(await client.rpc("deletion_queue"));
let removed = 0;
for (const id of accounts) {
  const bucket = client.storage.from("room-photos");
  try {
    while (true) {
      const photos = checked(await bucket.list(id, { limit: 100 }));
      if (!photos.length) break;
      checked(await bucket.remove(photos.map(({ name }) => id + "/" + name)));
    }
    checked(await client.auth.admin.deleteUser(id));
    removed++;
  } catch {
    console.error("An account purge failed and remains queued for retry.");
    process.exitCode = 1;
  }
}
console.log(`Purged ${removed} of ${accounts.length} queued accounts.`);
