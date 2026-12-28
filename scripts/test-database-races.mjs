import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";

// Exercises the photo quota and photo removal with real concurrent PostgreSQL
// connections, which PGlite cannot open. Needs psql and a disposable database
// that already has the migrations. It refuses anything that is not local.
const url = process.env.FLATLY_TEST_DATABASE_URL;
if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname))
  throw Error("Set FLATLY_TEST_DATABASE_URL to a disposable local database.");
const args = (sql) => [url, "-XAtq", "-v", "ON_ERROR_STOP=1", "-c", sql];
const once = (sql) =>
  execFileSync("psql", args(sql), { encoding: "utf8" }).trim();
const run = promisify(execFile);
const concurrently = async (statements) =>
  Promise.all(
    statements.map((sql) =>
      run("psql", args(sql)).then(
        ({ stdout }) => stdout.trim(),
        ({ stderr }) => stderr.trim(),
      ),
    ),
  );

const owner = randomUUID();
const path = () => `${owner}/${randomUUID()}.jpg`;
once(`insert into auth.users(id,email) values('${owner}','${owner}@example.invalid');
  insert into flatly.profiles(id,value) values('${owner}','{"role":"host"}');`);
try {
  // 20 of 24 slots are taken. Twelve uploads start together; four may proceed.
  once(
    `insert into flatly.photo_reservations(path,owner) select '${owner}/'||gen_random_uuid()||'.jpg','${owner}' from generate_series(1,20)`,
  );
  const reserved = await concurrently(
    Array.from(
      { length: 12 },
      () => `select public.reserve_room_photo('${owner}','${path()}')`,
    ),
  );
  assert.equal(reserved.filter((value) => value === "t").length, 4);
  assert.equal(reserved.filter((value) => value === "f").length, 8);
  // A retry of the same path must not take a second slot.
  once(`delete from flatly.photo_reservations where owner='${owner}'`);
  const retried = path();
  await concurrently(
    Array(6).fill(`select public.reserve_room_photo('${owner}','${retried}')`),
  );
  assert.equal(
    once(
      `select count(*) from flatly.photo_reservations where owner='${owner}'`,
    ),
    "1",
  );
  once(`delete from flatly.photo_reservations where owner='${owner}'`);

  // A listing save and a removal of the same photo: exactly one may win.
  for (let round = 0; round < 12; round++) {
    const photo = path();
    once(`insert into storage.objects(bucket_id,name,created_at) values('room-photos','${photo}',now()-interval '2 days');
      insert into flatly.listings(owner,value) values('${owner}','{"status":"draft","photos":[]}')
        on conflict(owner) do update set value=excluded.value;`);
    const save = `begin; select flatly.lock_person('${owner}'); select pg_sleep(0.0${round % 5});
      update flatly.listings set value='{"status":"draft","photos":["${photo}"]}' where owner='${owner}'; commit;`;
    await concurrently([
      save,
      `select public.claim_unused_photos('${owner}')`,
      `select public.claim_unused_photos()`,
    ]);
    const [saved, claimed] = once(
      `select exists(select from flatly.listings where owner='${owner}' and value->'photos' ? '${photo}')::int,
        exists(select from flatly.photo_removals where path='${photo}')::int`,
    )
      .split("|")
      .map(Number);
    assert.equal(saved + claimed, 1, `round ${round}: ${saved} ${claimed}`);
  }
  console.log("Passed concurrent photo quota and photo removal checks.");
} finally {
  // Storage rows cannot be deleted with SQL, so they stay in this database.
  once(`delete from flatly.photo_removals where path like '${owner}/%';
    delete from flatly.photo_reservations where owner='${owner}';
    delete from auth.users where id='${owner}';`);
}
