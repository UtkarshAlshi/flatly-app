import { createClient } from "@supabase/supabase-js";

// Operator-only cleanup for room photos that no listing references.
// Dry run by default: it prints a count and deletes nothing unless
// FLATLY_ORPHAN_PURGE=delete is set. Never print object names, which contain
// account IDs.
const url = process.env.FLATLY_SUPABASE_URL;
const secret = process.env.FLATLY_SUPABASE_ADMIN_KEY;
if (!url || !secret)
  throw Error("Set the operator-only Supabase URL and admin key.");
const hours = Number(process.env.FLATLY_ORPHAN_MIN_AGE_HOURS ?? "24");
if (!Number.isFinite(hours) || hours < 1)
  throw Error("FLATLY_ORPHAN_MIN_AGE_HOURS must be at least 1.");
const confirmed = process.env.FLATLY_ORPHAN_PURGE === "delete";

const client = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data, error } = await client.rpc("orphaned_room_photos", {
  min_age: `${hours} hours`,
});
if (error) throw Error("Could not list orphaned photos.");
const paths = /** @type {string[]} */ (data);
if (!confirmed) {
  console.log(
    `Dry run: ${paths.length} unreferenced photos older than ${hours} hours. ` +
      "Set FLATLY_ORPHAN_PURGE=delete to remove them.",
  );
} else {
  // Claim each batch first. A claimed photo can no longer be saved to a
  // listing, so nothing is deleted while it is being used again.
  let removed = 0;
  while (true) {
    const claim = await client.rpc("claim_unused_photos", {
      min_age: `${hours} hours`,
    });
    const batch = /** @type {string[] | null} */ (claim.data);
    if (!claim.error && !batch?.length) break;
    const result =
      claim.error ??
      (await client.storage.from("room-photos").remove(batch)).error;
    const finished =
      !result && (await client.rpc("finish_photo_removals", { paths: batch }));
    if (!finished || finished.error || !finished.data) {
      console.error(
        `Removal stopped after ${removed} photos. Run it again to resume.`,
      );
      process.exitCode = 1;
      break;
    }
    removed += finished.data;
  }
  console.log(`Removed ${removed} unreferenced photos.`);
}
