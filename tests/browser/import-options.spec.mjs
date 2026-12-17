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
  await page.getByLabel(/Load external images/).check();
  await load();
  await expect(page.getByLabel("Font family")).toHaveValue("trebuchet");
  await expect(page.getByLabel(/top margin/i)).toHaveValue("23");
  await expect(page.getByLabel(/Custom thickness/)).toHaveValue("550");
  await expect(page.getByLabel("Line spacing")).toHaveValue("relaxed");
  await expect(page.getByLabel(/Load external images/)).not.toBeChecked();
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("LONG_CHAT_TURN");
  await page.getByRole("button", {name: "Reset to defaults"}).click();
  await expect(page.getByLabel("Page theme")).toHaveValue("light");
  await expect(page.getByRole("combobox", {name: "Margins", exact:true})).toHaveValue("compact");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", {name: /Open print preview/}).click();
  await expect((await popup).locator("article .message")).toHaveCount(120);
});
