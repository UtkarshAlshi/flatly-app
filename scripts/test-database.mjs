import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// These tables and roles model the minimum Supabase SQL interface needed by the
// test. The full stack suite is still required to verify HTTP Auth and Storage.
const db = new PGlite();
const root = new URL("../supabase/", import.meta.url);
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema storage;
    create schema extensions;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(
        nullif(current_setting('request.jwt.claim.sub',true),''),
        nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'
      )::uuid
    $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets,name text,created_at timestamptz default now());
    create function storage.allow_only_operation(operation text) returns boolean language sql stable as $$
      select operation=nullif(regexp_replace(current_setting('storage.operation',true),'^storage[.]',''),'')
    $$;
    create function storage.allow_any_operation(operations text[]) returns boolean language sql stable as $$
      select nullif(regexp_replace(current_setting('storage.operation',true),'^storage[.]',''),'')=any(operations)
    $$;
    alter table storage.objects enable row level security;
    -- Supabase rejects direct deletes from Storage tables; mirror that so SQL
    -- tests cannot rely on them.
    create function storage.protect_delete() returns trigger language plpgsql as $$
    begin
      raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.';
    end $$;
    create trigger protect_objects_delete before delete on storage.objects
      for each statement execute function storage.protect_delete();
    grant usage on schema storage,auth to authenticated;
    grant select,insert on storage.objects to authenticated;
  `);
  const migrations = new URL("migrations/", root);
  for (const file of (await readdir(migrations))
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
    console.log("Applied " + file);
  }
  const sql = await readFile(new URL("tests/access.test.sql", root), "utf8");
  const assertions = sql.replace(
    /^create extension.*$|^select (?:plan|pass|\* from finish).*$/gm,
    "",
  );
  await db.exec(assertions);
  console.log(
    "Passed isolated PostgreSQL access, matching, consent, chat, moderation and deletion assertions.",
  );
} finally {
  await db.close();
}
