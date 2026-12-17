import {test, expect} from "@playwright/test";
import {longFixture} from "./fixtures.mjs";

const url = "https://chatgpt.com/share/00000000-0000-4000-8000-000000000000";

test("import stays in place and print preferences survive reload without saving chat data", async ({page, context}) => {
  const conversation = {...longFixture(120), url, capturedUrl: url};
  await page.route("**/api/shared-link/inspect", route => route.fulfill({json: {
    ok: true, retrieval: "complete", canonicalUrl: url, conversionReady: true, conversation, message: "Imported",
  }}));
  let popups = 0;
  page.on("popup", () => { popups++; });
  async function load() {
    await page.goto("/");
    await page.locator("#shared-link").fill(url);
    await page.getByRole("button", {name: "Import conversation", exact: true}).click();
    await expect(page.getByText(/120 messages imported/)).toBeVisible();
    expect(context.pages()).toHaveLength(1);
    expect(popups).toBe(0);
  }
  await load();
  await page.getByRole("button", {name: /Dark Trebuchet/}).click();
  await expect(page.getByLabel("Exclude my prompts")).toBeChecked();
  await page.getByRole("combobox", {name: "Messages", exact:true}).selectOption("all");
  await expect(page.getByLabel("Exclude my prompts")).not.toBeChecked();
  await page.getByRole("combobox", {name: "Margins", exact:true}).selectOption("custom");
  await page.getByLabel(/top margin/i).fill("23");
  await page.getByLabel("Text thickness").selectOption("custom");
  await page.getByLabel(/Custom thickness/).fill("550");
  await page.getByLabel("Line spacing").selectOption("relaxed");
  await expect(page.getByLabel(/Load external images/)).toHaveCount(0);
  await load();
  await expect(page.getByLabel("Font family")).toHaveValue("trebuchet");
  await expect(page.getByLabel(/top margin/i)).toHaveValue("23");
  await expect(page.getByLabel(/Custom thickness/)).toHaveValue("550");
  await expect(page.getByLabel("Line spacing")).toHaveValue("relaxed");
  await expect(page.getByRole("button", {name: /Open print preview/})).toHaveCount(1);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("LONG_CHAT_TURN");
  await page.getByRole("button", {name: "Reset to defaults"}).click();
  await expect(page.getByLabel("Page theme")).toHaveValue("light");
  await expect(page.getByRole("combobox", {name: "Margins", exact:true})).toHaveValue("compact");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", {name: /Open print preview/}).click();
  await expect((await popup).locator("article .message")).toHaveCount(120);
});

test("one preview button loads online images and waits for the fallback resource", async ({page,context}) => {
  const conversation = {...longFixture(2), url, capturedUrl: url};
  const sources = ["https://example.org/photo.png", "https://example.org/thumbnail.png"];
  conversation.messages[1].blocks.push({
    type:"image",mediaKind:"image",sourceType:"remote",src:sources[0],
    alternateSources:[sources[1]],alt:"Illustration",
  });
  const requests = [];
  await context.route("https://example.org/**", async route => {
    requests.push(route.request().url());
    if (requests.length === 1) return route.fulfill({status:404,body:"Missing"});
    return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><circle cx="20" cy="20" r="15"/></svg>'});
  });
  await page.route("**/api/shared-link/inspect",route=>route.fulfill({json:{
    ok:true,retrieval:"complete",canonicalUrl:url,conversionReady:true,conversation,message:"Imported",
  }}));
  await page.goto("/");
  await page.locator("#shared-link").fill(url);
  await page.getByRole("button",{name:"Import conversation",exact:true}).click();
  await expect(page.getByText(/Preview includes images/)).toBeVisible();
  expect(requests).toEqual([]);
  await expect(page.getByRole("button",{name:/preview.*pdf|preview pdf/i})).toHaveCount(1);
  const opened=page.waitForEvent("popup");
  await page.getByRole("button",{name:/Open print preview/}).click();
  const preview=await opened;
  await expect(preview.locator("button.primary")).toBeEnabled({timeout:15000});
  await expect(preview.getByAltText("Illustration")).toHaveJSProperty("naturalWidth",120);
  await expect(preview.locator(".media-placeholder")).toHaveCount(0);
  expect(requests).toEqual(sources);
});
