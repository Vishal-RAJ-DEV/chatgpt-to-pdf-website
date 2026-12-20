import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { organizeChange, paths } from "../src/lib/cloud/organization.ts";
import { windowLimit } from "../src/lib/rate-limit.ts";
import { fetchImage } from "../src/lib/cloud/remote-image.ts";
const files = [
  { name: "a", folder: "CSE/ML", title: "One.pdf" },
  { name: "b", folder: "CSE2", title: "One.pdf" },
];
test("folder operations rewrite only descendants, retain empty folders and reject cycles", () => {
  const result = organizeChange(files, ["CSE/Empty"], {
    kind: "folder",
    path: "CSE",
    to: "Year 1/CS",
  });
  assert.equal(result.labels.a.folder, "Year 1/CS/ML");
  assert.equal(result.labels.b.folder, "CSE2");
  assert.deepEqual(result.folders, ["Year 1/CS/Empty", "Year 1/CS"]);
  assert.throws(() =>
    organizeChange(files, [], { kind: "folder", path: "CSE", to: "CSE/New" }),
  );
  assert.throws(() =>
    organizeChange(files, [], { kind: "remove", path: "CSE" }),
  );
  assert.throws(() =>
    organizeChange(files, [], { kind: "create", path: "../x" }),
  );
  assert.ok(paths(files, []).includes("CSE"));
});
test("renames and bulk moves preserve storage identifiers", () => {
  assert.equal(
    organizeChange(files, [], { kind: "rename", name: "a", title: "Draft" })
      .labels.a.title,
    "Draft.pdf",
  );
  const result = organizeChange(files, ["New"], {
    kind: "move",
    names: ["a", "b"],
    to: "New",
  });
  assert.deepEqual(Object.keys(result.labels), ["a", "b"]);
  assert.deepEqual(
    Object.values(result.labels).map((l) => l.folder),
    ["New", "New"],
  );
  assert.equal(files[0].folder, "CSE/ML");
});
test("rate window rejects bursts and recovers independently", () => {
  const ok = windowLimit(2, 1000);
  assert.deepEqual(
    [ok("a", 0), ok("a", 1), ok("a", 2), ok("b", 3), ok("a", 1000)],
    [true, true, false, true, true],
  );
});
test("managed CDN fetch rejects redirects, non-images and excess bytes", async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const k of ["NODE_USE_ENV_PROXY", "HTTPS_PROXY"])
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  });
  process.env.NODE_USE_ENV_PROXY = "1";
  process.env.HTTPS_PROXY = "http://localhost:3128";
  const url = new URL("https://images.openai.com/sample");
  const request = () => fetchImage(url, AbortSignal.timeout(1000), () => {});
  const f = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("html"),
  );
  await assert.rejects(request());
  assert.equal(f.mock.calls[0].arguments[1].redirect, "error");
  f.mock.mockImplementation(
    async () =>
      new Response(new Uint8Array(10485761), {
        headers: { "Content-Type": "image/png" },
      }),
  );
  await assert.rejects(request(), /too large/);
  f.mock.mockImplementation(
    async () =>
      new Response("data", { headers: { "Content-Type": "image/png" } }),
  );
  assert.equal((await request()).body.length, 4);
});
test("library RLS isolates accounts, rejects stale writes and enforces the quota", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create schema auth; create schema storage;create role authenticated; create role anon;
create function auth.uid() returns uuid language sql stable as $$select current_setting('app.actor')::uuid$$;
create table auth.users(id uuid primary key);
create table storage.objects(bucket_id text, owner_id text, metadata jsonb);
grant usage on schema auth,storage to authenticated;
grant all on storage.objects to authenticated;
alter table storage.objects enable row level security;
create policy baseline on storage.objects to authenticated using(true) with check(true);`);
  const sql = readFileSync(
    "supabase/migrations/202612200001_pdf_library.sql",
    "utf8",
  );
  await db.exec(sql);
  await db.exec(sql);
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  await db.exec(`insert into auth.users values ('${a}'),('${b}');set role authenticated;set app.actor='${a}';
insert into public.pdf_library values ('${a}',1,'[]','{}');
insert into storage.objects values ('cobalt-pdfs','${a}','{"size":524288000}');`);
  await assert.rejects(
    db.exec(`insert into storage.objects values ('cobalt-pdfs','${a}','{}')`),
  );
  assert.equal(
    (
      await db.query(
        "update public.pdf_library set version=2 where version=0 returning *",
      )
    ).rows.length,
    0,
  );
  await db.exec(`set app.actor='${b}'`);
  assert.deepEqual(
    (await db.query("select * from public.pdf_library")).rows,
    [],
  );
  await assert.rejects(
    db.exec(`insert into public.pdf_library values ('${a}',2,'[]','{}')`),
  );
  assert.equal(
    (await db.query("select public.cobalt_has_room() ok")).rows[0].ok,
    true,
  );
});
