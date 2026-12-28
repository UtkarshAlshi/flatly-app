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
    let previousFirst;
    while (true) {
      const photos = checked(await bucket.list(id, { limit: 100 }));
      if (!photos.length) break;
      if (photos[0].name === previousFirst)
        throw Error("Storage cleanup did not advance.");
      previousFirst = photos[0].name;
      if (
        photos.some(({ id: objectId, name }) => !objectId || name.includes("/"))
      )
        throw Error(
          "Unexpected Storage folder. Resolve manually before deleting Auth.",
        );
      checked(await bucket.remove(photos.map(({ name }) => id + "/" + name)));
    }
    checked(await client.auth.admin.deleteUser(id));
    removed++;
  } catch {
    const deferred = await client.rpc("defer_deletion", { account: id });
    console.error(
      deferred.error
        ? `Purge failed for ${id} and its retry could not be deferred.`
        : `Purge failed for ${id} and was deferred for 15 minutes.`,
    );
    process.exitCode = 1;
  }
}
console.log(`Purged ${removed} of ${accounts.length} queued accounts.`);

// Retention periods are in the flatly.retention table.
const records = checked(await client.rpc("purge_moderation_records"));
console.log(
  `Cleared the content of ${records.reports} reports, ${records.cases} case records and ${records.emails} email records.`,
);
