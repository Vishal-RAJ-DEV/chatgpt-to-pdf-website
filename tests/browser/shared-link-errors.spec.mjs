import { test, expect } from "@playwright/test";
import { importExportedConversation } from "../../src/lib/import/export-conversation.ts";

const url = "https://chatgpt.com/share/6ae00e67-ccd0-83ee-9e89-4dc44c105407";

async function inspectWith(page, status, body) {
  await page.route("**/api/shared-link/inspect", async (route) => {
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body)
    });
  });
  await page.goto("/#inspector");
  await page.locator("#shared-link").fill(url);
  await page.getByRole("button", { name: "Import conversation" }).click();
}

function failedRetrieval(code, message = "The import service returned a controlled failure.") {
  return {
    ok: true,
    canonicalUrl: url,
    retrieval: "failed",
    conversionReady: false,
    code,
    message
  };
}

test("upstream 503 is shown as an availability failure with deliberate retry", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/shared-link/inspect", async (route) => {
    attempts++;
    if (attempts === 1) {
      await route.fulfill({
        status: 502,
        contentType: "application/json",
        body: JSON.stringify(failedRetrieval("UPSTREAM_UNAVAILABLE", "ChatGPT returned an upstream error for this share."))
      });
      return;
    }

    const { conversation } = importExportedConversation({
      title: "Recovered after retry",
      current_node: "answer",
      mapping: {
        prompt: { parent: null, message: { id: "retry-user", author: { role: "user" }, content: { parts: ["Retry prompt"] } } },
        answer: { parent: "prompt", message: { id: "retry-assistant", author: { role: "assistant" }, content: { parts: ["Retry succeeded"] } } }
      }
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        canonicalUrl: url,
        retrieval: "complete",
        conversionReady: true,
        conversation,
        message: "Conversation imported."
      })
    });
  });

  await page.goto("/#inspector");
  await page.locator("#shared-link").fill(url);
  await page.getByRole("button", { name: "Import conversation" }).click();

  const alert = page.locator('[role="alert"][aria-live="polite"]').filter({ hasText: "ChatGPT could not provide this share" });
  await expect(alert.getByText("ChatGPT could not provide this share", { exact: true })).toBeVisible();
  await expect(alert).toContainText("upstream server error");
  await expect(alert).toContainText("HTTP 502");
  await expect(page.getByRole("button", { name: "Retry import" })).toBeVisible();

  await page.getByRole("button", { name: "Retry import" }).click();
  await expect(page.getByText("Conversation ready", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recovered after retry" })).toBeVisible();
  expect(attempts).toBe(2);
});

for (const scenario of [
  {
    name: "not-found shares advise recreating the share and do not offer retry",
    status: 404,
    code: "SHARE_NOT_FOUND",
    title: "This shared conversation was not found",
    expected: "create or publish a new share link"
  },
  {
    name: "unsupported share payloads recommend a local capture",
    status: 422,
    code: "UNSUPPORTED_SHARE_FORMAT",
    title: "This share format is not supported yet",
    expected: "Do not keep retrying the same response"
  },
  {
    name: "malformed transcript data is distinct from unsupported page formats",
    status: 422,
    code: "INVALID_SHARE_PAYLOAD",
    title: "The returned conversation data is malformed",
    expected: "Capture the page again"
  },
  {
    name: "oversized captures explain the bounded import limit",
    status: 413,
    code: "SHARE_TOO_LARGE",
    title: "The captured page exceeds the safe size limit",
    expected: "8 MB"
  }
]) {
  test(scenario.name, async ({ page }) => {
    await inspectWith(page, scenario.status, failedRetrieval(scenario.code, "Fixture failure message."));
    const alert = page.locator('[role="alert"][aria-live="polite"]').filter({ hasText: scenario.title });
    await expect(alert.getByText(scenario.title, { exact: true })).toBeVisible();
    await expect(alert).toContainText(scenario.expected);
    await expect(alert).toContainText(scenario.code);
    await expect(page.getByRole("button", { name: "Retry import" })).toHaveCount(0);
  });
}

test("disabled server retrieval is explicit and routes users to browser-local capture", async ({ page }) => {
  await inspectWith(page, 200, {
    ok: true,
    canonicalUrl: url,
    retrieval: "disabled",
    conversionReady: false,
    code: "SERVER_RETRIEVAL_DISABLED",
    message: "The shared-link URL is valid, but server-side retrieval is disabled for this deployment.",
    nextStep: "browser-capture"
  });

  await expect(page.locator('[role="alert"][aria-live="polite"]').filter({ hasText: "Server retrieval is disabled" })
    .getByText("Server retrieval is disabled", { exact: true })).toBeVisible();
  await expect(page.getByText("Capture the open conversation (without a server)", { exact: true })).toBeVisible();
  await expect(page.getByText("Nothing is fetched from ChatGPT by this website's server.", { exact: false })).toBeVisible();
});

test("invalid share URLs show validation guidance instead of an import failure", async ({ page }) => {
  await inspectWith(page, 400, {
    ok: false,
    code: "UNSUPPORTED_HOST",
    message: "The link must come from chatgpt.com."
  });

  await expect(page.locator('[role="alert"][aria-live="polite"]').getByText("Only ChatGPT share links are supported", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry import" })).toHaveCount(0);
});

test("capture-source mismatch gives a file-specific recovery instruction", async ({ page }) => {
  await inspectWith(page, 200, {
    ok: true,
    canonicalUrl: url,
    retrieval: "disabled",
    conversionReady: false,
    code: "SERVER_RETRIEVAL_DISABLED",
    message: "Server retrieval disabled."
  });

  await page.locator("#captured-html-file").setInputFiles({
    name: "wrong-share.html",
    mimeType: "text/html",
    buffer: Buffer.from("<!doctype html><html><head><meta name='chatpdf-capture-source' content='https://chatgpt.com/share/00000000-0000-4000-8000-000000000001'></head><body>Captured</body></html>")
  });

  const captureAlert = page.getByRole("alert").filter({ hasText: "This capture belongs to a different share link" });
  await expect(captureAlert.getByText("This capture belongs to a different share link", { exact: true })).toBeVisible();
  await expect(captureAlert).toContainText("Open the validated share link");
});


test("malformed local HTML is never reported as a successful capture import", async ({ page }) => {
  await inspectWith(page, 200, {
    ok: true,
    canonicalUrl: url,
    retrieval: "disabled",
    conversionReady: false,
    code: "SERVER_RETRIEVAL_DISABLED",
    message: "Server retrieval disabled."
  });

  await page.locator("#captured-html-file").setInputFiles({
    name: "malformed-share.html",
    mimeType: "text/html",
    buffer: Buffer.from("<!doctype html><html><head><meta name='chatpdf-capture-source' content='" + url + "'></head><body><p>Not a supported transcript</p></body></html>")
  });

  const probeAlert = page.locator('[role="alert"]').filter({ hasText: "No readable conversation was found" });
  await expect(probeAlert).toBeVisible();
  await expect(probeAlert).toContainText("NO_CONVERSATION");
  await expect(page.getByText("Captured HTML imported locally.", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Structured conversation extracted (partial snapshot)", { exact: true })).toHaveCount(0);
});

test("incomplete assistant replies offer recovery without opening PDF Studio", async ({ page }) => {
  await inspectWith(page, 422, failedRetrieval("INCOMPLETE_SHARE"));
  const alert = page.getByRole("alert").filter({ hasText: "An answer is missing from this share" });
  await expect(alert).toContainText("ChatGPT data export");
  await expect(page.getByRole("button", { name: "Retry import" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open print preview/ })).toHaveCount(0);
});
