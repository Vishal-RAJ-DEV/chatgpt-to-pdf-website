import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createSaveHandler } from "../../src/lib/cloud/save.ts";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile } from "node:fs/promises";

const host = "https://cobalt-test.supabase.co";
const user = {
  id: "285fe530-a86e-4f03-b439-5616c9299668",
  aud: "authenticated",
  role: "authenticated",
  email: "reader@example.org",
  user_metadata: {},
  app_metadata: { provider: "email" },
};
const button = (page, name) => page.getByRole("button", { name, exact: true });

test("unauthenticated save is rejected by the deployed route before parsing", async ({
  request,
}) => {
  const response = await request.post("/api/files", { data: {} });
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toContain("no-store");
});

test("signed-in Studio saves a real searchable PDF, reloads, downloads, and deletes only after confirmation", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(
    process.env.NEXT_PUBLIC_SUPABASE_URL !== host,
    "Requires isolated fixture build",
  );
  process.env.CLOUD_PDF_ORIGIN = baseURL;
  let object,
    uploaded,
    saveCount = 0;
  const save = createSaveHandler((token) =>
    createClient(host, "sb_publishable_test_fixture", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: "Bearer " + token },
        fetch: async (url, opts) => {
          const path = new URL(url).pathname;
          if (path === "/auth/v1/user") return Response.json(user);
          if (
            !path.startsWith("/storage/v1/object/cobalt-pdfs/" + user.id + "/")
          )
            return new Response(null, { status: 403 });
          uploaded = opts.body;
          object = {
            id: crypto.randomUUID(),
            name: path.split("/").pop(),
            metadata: { size: uploaded.length },
            created_at: new Date().toISOString(),
          };
          return Response.json({ Key: path, Id: object.id });
        },
      },
    }),
  );
  await context.route(host + "/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    if (path.endsWith("/settings"))
      return route.fulfill({ json: { external: { google: false } } });
    if (path.endsWith("/token"))
      return route.fulfill({
        json: {
          user,
          access_token: "fixture-token",
          refresh_token: "fixture-refresh",
          token_type: "bearer",
          expires_in: 3600,
        },
      });
    if (path.endsWith("/logout")) return route.fulfill({ status: 204 });
    expect(request.headers().authorization).toBe("Bearer fixture-token");
    if (path.endsWith("/pdf_library")) return route.fulfill({ json: [] });
    if (path.endsWith("/list/cobalt-pdfs")) {
      expect(request.postDataJSON().prefix).toBe(user.id);
      return route.fulfill({ json: object ? [object] : [] });
    }
    if (request.method() === "DELETE") {
      expect(request.postDataJSON().prefixes).toEqual([
        user.id + "/" + object.name,
      ]);
      const removed = object;
      object = null;
      return route.fulfill({ json: [removed] });
    }
    if (object && path.endsWith("/" + user.id + "/" + object.name))
      return route.fulfill({ contentType: "application/pdf", body: uploaded });
    return route.abort();
  });
  await page.route("**/api/files", async (route) => {
    saveCount++;
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer fixture-token");
    // Only the provider is simulated. Use the real validation, Chromium renderer,
    // Supabase upload client and response contract.
    const res = await save(
      new Request(request.url(), {
        method: "POST",
        body: request.postDataBuffer(),
        headers: request.headers(),
      }),
    );
    await route.fulfill({
      status: res.status,
      contentType: "application/json",
      body: await res.text(),
    });
  });
  await page.goto("/features/text-to-pdf");
  await page
    .locator("#paste-content")
    .fill(
      "User:\nExcluded question\n\nAssistant:\n## Private study notes\n\nHere is $x^2$.\n\n```js\nconst answer = 42;\n```",
    );
  await button(page, "Import pasted content").click();
  await page.getByLabel("Exclude my prompts").check();
  expect(saveCount).toBe(0);
  await button(page, "Log in").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(user.email);
  await dialog.getByLabel("Password", { exact: true }).fill("Test-only-123!");
  await button(dialog, "Log in").click();
  await page.getByLabel("Folder (optional)").fill("Engineering / Unit 1");
  await button(page, "Save to My Files").click();
  await expect(button(page, "Saved to My Files")).toBeDisabled({
    timeout: 50000,
  });
  expect(saveCount).toBe(1);
  expect(context.pages()).toHaveLength(1);
  await page.getByRole("link", { name: "View My Files" }).click();
  await page.waitForURL("**/features/cloud-storage");
  await page.reload();
  const download = button(page, "Download Pasted conversation.pdf");
  await expect(download).toBeVisible();
  await expect(page.getByText("Decision trees.pdf")).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 780 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  const search = page.getByRole("searchbox");
  await search.fill("absent");
  await expect(page.getByText("No matching files.")).toBeVisible();
  await search.fill("Engineering");
  await button(page, "Folders").click();
  await expect(
    page.locator("summary").filter({ hasText: "Unit 1" }),
  ).toBeVisible();
  await expect(download).toBeVisible();
  await search.fill("");
  await button(page, "Tree").click();
  await expect(
    page.getByRole("complementary", { name: "File explorer" }),
  ).toBeVisible();
  await expect(download).toBeVisible();
  await expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  const pending = page.waitForEvent("download");
  await download.click();
  const file = await pending;
  const bytes = await readFile(await file.path());
  expect(bytes.equals(uploaded)).toBe(true);
  const task = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
  });
  const pdf = await task.promise;
  const text = (await (await pdf.getPage(1)).getTextContent()).items
    .map((item) => item.str)
    .join(" ");
  expect(text).toContain("Private study notes");
  expect(text).not.toContain("Excluded question");
  await task.destroy();
  const remove = button(page, "Delete Pasted conversation.pdf");
  page.once("dialog", (dialog) => dialog.dismiss());
  await remove.click();
  await expect(download).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(page.getByText("No saved PDFs yet")).toBeVisible();
});

test("private library edits, drag and drop, nested folders and bulk actions persist", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.NEXT_PUBLIC_SUPABASE_URL !== host,
    "Requires isolated fixture build",
  );
  const { newObjectName } = await import("../../src/lib/cloud/file.ts");
  let files = ["Lecture", "Tutorial", "Extra"].map((title) => ({
    name: newObjectName(title, "Courses/Math"),
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    metadata: { size: 5120 },
  }));
  let layout = null;
  await context.route(host + "/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path.endsWith("/settings"))
      return route.fulfill({ json: { external: { google: false } } });
    if (path.endsWith("/token"))
      return route.fulfill({
        json: {
          user,
          access_token: "fixture-token",
          refresh_token: "fixture-refresh",
          token_type: "bearer",
          expires_in: 3600,
        },
      });
    expect(req.headers().authorization).toBe("Bearer fixture-token");
    if (path.endsWith("/list/cobalt-pdfs"))
      return route.fulfill({ json: files });
    if (path.endsWith("/pdf_library")) {
      if (req.method() === "GET")
        return route.fulfill({ json: layout ? [layout] : [] });
      const body = req.postDataJSON();
      if (!layout) expect(body.owner).toBe(user.id);
      else
        expect(new URL(req.url()).searchParams.get("version")).toBe(
          "eq." + layout.version,
        );
      layout = { ...layout, ...body };
      return route.fulfill({ json: layout });
    }
    if (req.method() === "DELETE") {
      const prefixes = req.postDataJSON().prefixes;
      const removed = files.filter((f) =>
        prefixes.includes(user.id + "/" + f.name),
      );
      files = files.filter((f) => !removed.includes(f));
      return route.fulfill({ json: removed });
    }
    return route.abort();
  });
  await page.goto("/features/cloud-storage");
  await button(page, "Log in").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(user.email);
  await dialog.getByLabel("Password", { exact: true }).fill("Test-only-123!");
  await button(dialog, "Log in").click();
  await button(page, "New folder").click();
  await dialog.getByLabel("Folder path").fill("Archive");
  await button(dialog, "Create folder").click();
  const folder = (name) =>
    page.locator("summary").filter({ hasText: new RegExp("^" + name + "$") });
  await folder("Archive").click({ button: "right" });
  await dialog.getByLabel("Folder path").fill("Saved");
  await button(dialog, "Rename or move folder").click();
  await expect(folder("Saved")).toBeVisible();
  await button(page, "Tree").click();
  const tree = page.getByRole("complementary", { name: "File explorer" });
  await button(tree, "Lecture.pdf").click({ button: "right" });
  await dialog.getByLabel("Filename").fill("Week 1");
  await button(dialog, "Rename file").click();
  await folder("Saved").evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await button(tree, "Week 1.pdf").dragTo(folder("Saved"), { steps: 12 });
  await expect(page.locator("article small")).toContainText("Saved");
  await page.reload();
  await expect(
    page.locator("li").filter({ hasText: "Week 1.pdf" }),
  ).toContainText("Saved");
  await page.getByLabel("Select Tutorial.pdf").check();
  await page.getByLabel("Select Extra.pdf").check();
  await button(page, "Move selected (2)").click();
  await dialog.getByLabel("Destination").selectOption("Saved");
  await button(dialog, "Move here").click();
  await expect(
    page.locator("li").filter({ hasText: "Tutorial.pdf" }),
  ).toContainText("Saved");
  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByLabel(/Select all/).check();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  page.once("dialog", (d) => d.accept());
  await button(page, "Delete selected (3)").click();
  await expect(page.getByText("No matching files.")).toBeVisible();
  await button(page, "Folders").click();
  await expect(folder("Saved")).toBeVisible();
  expect(files.length).toBe(0);
});
