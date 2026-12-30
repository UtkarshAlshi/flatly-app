// Restores a backup into an empty local Supabase and compares every row,
// sign-in records included. It refuses any database that is not on this
// computer or that already has accounts.
// Usage: node scripts/restore-backup-locally.mjs <backup.json> <local-database-url>
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const [file, address] = process.argv.slice(2);
if (!file || !address)
  throw new Error(
    "Usage: node scripts/restore-backup-locally.mjs <backup.json> <local-database-url>",
  );
if (!["127.0.0.1", "localhost"].includes(new URL(address).hostname))
  throw new Error(
    "This script only restores into a database on this computer.",
  );
const saved = JSON.parse(await readFile(file, "utf8"));
const psql = (sql) =>
  execFileSync("psql", [address, "-XqAt", "-v", "ON_ERROR_STOP=1"], {
    encoding: "utf8",
    input: sql,
    maxBuffer: 1 << 30,
  }).trim();
const text = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'`;

if (psql("select count(*) from auth.users") !== "0")
  throw new Error("The local database already has accounts.");
const version = psql(
  "select max(version) from supabase_migrations.schema_migrations",
);
if (version !== saved.migration)
  throw new Error(`The backup needs migration ${saved.migration}.`);

const tables = {
  "auth.users": saved.users,
  "auth.identities": saved.identities,
};
for (const [name, rows] of Object.entries(saved.tables))
  tables[`flatly.${name}`] = rows;

const steps = [
  "set standard_conforming_strings=on;",
  "begin;",
  "set local session_replication_role=replica;",
];
for (const [name, rows] of Object.entries(tables)) {
  const columns = psql(
    `select string_agg(quote_ident(attname),',') from pg_attribute where attrelid='${name}'::regclass and attnum>0 and not attisdropped and attgenerated=''`,
  );
  if (name.startsWith("flatly.")) steps.push(`delete from ${name};`);
  steps.push(
    `insert into ${name}(${columns}) overriding system value select ${columns} from jsonb_populate_recordset(null::${name},${text(rows)}::jsonb);`,
    `do $check$ begin if exists(
      (select to_jsonb(r) from ${name} r except all select value from jsonb_array_elements(${text(rows)}::jsonb))
      union all
      (select value from jsonb_array_elements(${text(rows)}::jsonb) except all select to_jsonb(r) from ${name} r)
    ) then raise exception '${name} did not restore exactly'; end if; end $check$;`,
  );
}
// New rows must not reuse a restored number.
steps.push(
  `do $next$ declare c record; begin
    for c in select attrelid::regclass as source, attname as name from pg_attribute
      where attidentity<>'' and attrelid in (select oid from pg_class where relnamespace='flatly'::regnamespace and relkind='r')
    loop
      execute format('select setval(pg_get_serial_sequence(%L,%L),max(%I)) from %s having max(%I) is not null',c.source,c.name,c.name,c.source,c.name);
    end loop;
  end $next$;`,
);
steps.push("commit;");
psql(steps.join("\n"));
console.log(
  "Restored and compared " +
    Object.entries(tables)
      .map(([name, rows]) => `${rows.length} ${name}`)
      .join(", ") +
    ".",
);
