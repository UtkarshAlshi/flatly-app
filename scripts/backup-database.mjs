// Saves one JSON copy of Flatly's rows and sign-in records from a hosted
// project, then proves Flatly's rows restore into an empty local database.
// Sign-in records are saved but not test-restored here, because the local
// database has only a stand-in for Supabase Auth: restore-backup-locally.mjs
// checks them.
// Usage: node scripts/backup-database.mjs <project-ref> <new-file.json>
// The file holds personal data. Room photos are not included.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const [ref, file] = process.argv.slice(2);
if (!/^[a-z]{20}$/.test(ref ?? "") || !file?.endsWith(".json"))
  throw new Error(
    "Usage: node scripts/backup-database.mjs <project-ref> <new-file.json>",
  );

// One statement, so every table is copied from the same moment.
const copy = `select jsonb_build_object(
  'migration',(select max(version) from supabase_migrations.schema_migrations),
  'users',(select coalesce(jsonb_agg(to_jsonb(u)),'[]') from auth.users u),
  'identities',(select coalesce(jsonb_agg(to_jsonb(i)),'[]') from auth.identities i),
  'tables',(select jsonb_object_agg(t.tablename,
    (xpath('/row/rows/text()',query_to_xml(format(
      'select encode(convert_to(coalesce(jsonb_agg(to_jsonb(r)),''[]'')::text,''UTF8''),''base64'') as rows from flatly.%I r',
      t.tablename),false,true,'')))[1]::text)
    from pg_tables t where t.schemaname='flatly'))::text as copy`;
const folder = await mkdtemp(join(tmpdir(), "flatly-backup-"));
let saved;
try {
  const query = join(folder, "copy.sql");
  const handle = await open(query, "wx", 0o600);
  await handle.writeFile(copy);
  await handle.close();
  const output = execFileSync(
    "supabase",
    [
      "db",
      "query",
      `--remote=${ref}`,
      "--read-only",
      "--output-format",
      "json",
      "--file",
      query,
    ],
    {
      encoding: "utf8",
      maxBuffer: 1 << 30,
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  const start = output.search(/[[{]/);
  const reply = JSON.parse(output.slice(start));
  saved = JSON.parse((reply.rows ?? reply)[0].copy);
} finally {
  await rm(folder, { recursive: true, force: true });
}
for (const [name, rows] of Object.entries(saved.tables))
  saved.tables[name] = JSON.parse(Buffer.from(rows, "base64").toString("utf8"));

const db = new PGlite();
try {
  await db.exec(
    await readFile(new URL("supabase-stubs.sql", import.meta.url), "utf8"),
  );
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  const files = (await readdir(migrations))
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .filter((name) => name.split("_")[0] <= saved.migration);
  if (files.at(-1)?.split("_")[0] !== saved.migration)
    throw new Error("This checkout does not have the project's migrations.");
  for (const name of files)
    await db.exec(await readFile(new URL(name, migrations), "utf8"));
  // Triggers and foreign keys wait until every table is back.
  await db.exec("set session_replication_role=replica");
  await db.query(
    "insert into auth.users select id,email from jsonb_populate_recordset(null::auth.users,$1::jsonb)",
    [JSON.stringify(saved.users)],
  );
  for (const [name, rows] of Object.entries(saved.tables)) {
    const columns = (
      await db.query(
        "select quote_ident(attname) as name from pg_attribute where attrelid=$1::regclass and attnum>0 and not attisdropped and attgenerated=''",
        [`flatly.${name}`],
      )
    ).rows
      .map((column) => column.name)
      .join(",");
    await db.exec(`delete from flatly.${name}`);
    await db.query(
      `insert into flatly.${name}(${columns}) overriding system value select ${columns} from jsonb_populate_recordset(null::flatly.${name},$1::jsonb)`,
      [JSON.stringify(rows)],
    );
    const same = await db.query(
      `select not exists(
        (select to_jsonb(r) from flatly.${name} r except all select value from jsonb_array_elements($1::jsonb))
        union all
        (select value from jsonb_array_elements($1::jsonb) except all select to_jsonb(r) from flatly.${name} r)) as same`,
      [JSON.stringify(rows)],
    );
    if (!same.rows[0].same) throw new Error(`${name} did not restore exactly.`);
  }
} finally {
  await db.close();
}
const target = await open(file, "wx", 0o600);
await target.writeFile(JSON.stringify(saved));
await target.close();
console.log(
  `Saved ${saved.users.length} sign-in records without a restore test. Saved and test-restored ` +
    Object.entries(saved.tables)
      .map(([name, rows]) => `${rows.length} ${name}`)
      .join(", ") +
    ".",
);
