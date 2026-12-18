import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
test("private PDF policies protect every operation, even with unrelated broad policies", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create schema storage; create schema auth; create role authenticated; create role anon;
create function auth.uid() returns uuid as $$select nullif(current_setting('app.actor',true),'')::uuid$$ language sql;
create table storage.buckets(id text primary key, name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,owner_id text);
alter table storage.objects enable row level security;
grant usage on schema storage,auth to authenticated,anon;
grant all on storage.objects to authenticated,anon;
create policy unrelated on storage.objects for all using(true) with check(true);`);
  const sql = readFileSync(
    "supabase/migrations/202612180001_private_pdfs.sql",
    "utf8",
  );
  await db.exec(sql);
  await db.exec(sql);
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  const insert = (owner, folder) =>
    db.query("insert into storage.objects values ('cobalt-pdfs',$1,$2)", [
      folder + "/" + crypto.randomUUID() + "--YWJj.pdf",
      owner,
    ]);
  await db.exec("set role authenticated;set app.actor='" + a + "'");
  await insert(a, a);
  await assert.rejects(insert(a, b));
  await assert.rejects(insert(b, a));
  assert.equal(
    (await db.query("select * from storage.objects")).rows.length,
    1,
  );
  assert.equal(
    (await db.query("update storage.objects set name='bad' returning *")).rows
      .length,
    0,
  );
  await db.exec("set app.actor='" + b + "'");
  assert.equal(
    (await db.query("select * from storage.objects")).rows.length,
    0,
  );
  assert.equal(
    (await db.query("delete from storage.objects returning *")).rows.length,
    0,
  );
  await db.exec("reset role;set role anon;set app.actor=''");
  await assert.rejects(insert(a, a));
  assert.equal(
    (await db.query("select * from storage.objects")).rows.length,
    0,
  );
  await db.exec("reset role;set role authenticated;set app.actor='" + a + "'");
  assert.equal(
    (await db.query("delete from storage.objects returning *")).rows.length,
    1,
  );
});
