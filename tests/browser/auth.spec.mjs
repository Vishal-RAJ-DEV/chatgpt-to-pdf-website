import { test, expect } from "@playwright/test";

const host = "https://cobalt-test.supabase.co";
const email = "reader@example.org";
const password = "Test-only-123!";
const user = {
  id: "285fe530-a86e-4f03-b439-5616c9299668",
  aud: "authenticated",
  role: "authenticated",
  email,
  user_metadata: {},
  app_metadata: { provider: "email" },
};
const session = {
  user,
  access_token: "fixture-token",
  refresh_token: "fixture-refresh",
  token_type: "bearer",
  expires_in: 3600,
};
const button = (page, name) => page.getByRole("button", { name, exact: true });

test("an invalid link is cleared and cannot redirect the browser", async ({
  page,
}) => {
  await page.goto(
    "/auth/callback?error=denied&next=https://example.org/#access_token=invalid",
  );
  await expect(page.getByText("Link unavailable")).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/callback$/);
  await expect(page.locator("input")).toHaveCount(0);
});

test("declined consent offers a safe return without exposing provider details", async ({
  page,
}) => {
  await page.goto(
    "/auth/callback?error=access_denied&error_description=private",
  );
  await expect(page.getByText("Sign-in cancelled")).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/callback$/);
  await expect(page.locator("body")).not.toContainText("private");
});

test.describe("Supabase SDK against an isolated test project", () => {
  test.skip(
    process.env.NEXT_PUBLIC_SUPABASE_URL !== host,
    "Requires the fixture build. Never send test credentials to a real project.",
  );
  test.beforeEach(async ({ context, page }) => {
    await context.route(host + "/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname;
      if (path.endsWith("/settings"))
        return route.fulfill({ json: { external: { google: true } } });
      if (path.endsWith("/authorize")) {
        expect(url.searchParams.get("provider")).toBe("google");
        expect(url.searchParams.get("code_challenge_method")).toMatch(
          /^s256$/i,
        );
        return route.fulfill({
          status: 302,
          headers: {
            location: url.searchParams.get("redirect_to") + "?code=provider",
          },
        });
      }
      if (path.endsWith("/logout")) return route.fulfill({ status: 204 });
      const body = req.postDataJSON();
      if (path.endsWith("/signup") || path.endsWith("/recover")) {
        expect(body.email).toBe(email);
        expect(body.code_challenge).toBeTruthy();
        expect(url.searchParams.get("redirect_to")).toBe(
          new URL("/auth/callback", page.url()).href,
        );
        return route.fulfill({ json: path.endsWith("/signup") ? user : {} });
      }
      if (path.endsWith("/user") && req.method() === "PUT") {
        expect(body.password).toBe(password);
        return route.fulfill({ json: user });
      }
      if (path.endsWith("/token")) {
        if (body.auth_code) expect(body.code_verifier).toBeTruthy();
        else if (body.password !== password)
          return route.fulfill({
            status: 400,
            json: {
              error_code: "invalid_credentials",
              message: "Private provider diagnostic",
            },
          });
        return route.fulfill({ json: session });
      }
      return route.abort();
    });
    await page.goto("/");
  });

  test("email login, rejected credentials, reload and local logout preserve imported text", async ({
    page,
  }) => {
    await page.goto("/features/text-to-pdf");
    await page.locator("#paste-content").fill("Assistant:\nKeep this text.");
    await button(page, "Log in").click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Email").fill(email);
    await form.getByLabel("Password", { exact: true }).fill("wrong");
    await button(form, "Log in").click();
    await expect(form.getByRole("alert")).toContainText("Check your email");
    await form.getByLabel("Password", { exact: true }).fill(password);
    await button(form, "Log in").click();
    await expect(button(page, "Account")).toBeVisible();
    await expect(page.locator("#paste-content")).toHaveValue(/Keep this text/);
    expect(
      await page.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain(password);
    await page.reload();
    await button(page, "Account").click();
    await expect(form).toContainText(email);
    await button(form, "Log out").click();
    await expect(button(page, "Log in")).toBeVisible();
    await page.reload();
    await expect(button(page, "Log in")).toBeVisible();
  });
  test("mobile signup and verification", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 730 });
    await button(page, "Log in").click();
    await button(page, "Create account").click();
    await page.getByLabel("Email").fill(email);
    await page.locator("input[name=password]").fill(password);
    await button(page, "Create account").click();
    await expect(page.getByRole("dialog")).toContainText("Check your inbox");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
    await page.goto("/auth/callback?code=verified");
    await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
    await page.getByText("Go to Chat to PDF").click();
    await expect(button(page, "Account")).toBeVisible();
  });
  test("recovery requires a valid link and matching passwords", async ({
    page,
  }) => {
    await button(page, "Log in").click();
    await button(page, "Forgot password?").click();
    await page.getByLabel("Email").fill(email);
    await button(page, "Send reset link").click();
    await expect(page.getByRole("dialog")).toContainText("reset email");
    await page.goto("/auth/callback?code=reset");
    await page.getByLabel("New password").fill(password);
    await page.getByLabel("Confirm password").fill("mismatched");
    await button(page, "Update password").click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "must match",
    );
    await page.getByLabel("Confirm password").fill(password);
    await button(page, "Update password").click();
    await expect(page.getByText("Password updated")).toBeVisible();
  });
  test("expired codes without a verifier cannot create sessions", async ({
    page,
  }) => {
    await page.goto("/auth/callback?code=missing-verifier");
    await expect(page.getByText("Link unavailable")).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/callback$/);
    await page.getByText("Go to Chat to PDF").click();
    await expect(button(page, "Log in")).toBeVisible();
  });
  test("blocked Google popups leave email login available", async ({
    page,
  }) => {
    await page.evaluate(() => {
      window.open = () => null;
    });
    await button(page, "Log in").click();
    await button(page, "Continue with Google").click();
    await expect(page.getByRole("dialog")).toContainText("Allow pop-ups");
    await expect(page.getByLabel("Email")).toBeEnabled();
  });
  test("a project with Google disabled still offers email", async ({
    page,
  }) => {
    await page.route(host + "/auth/v1/settings", (route) =>
      route.fulfill({ json: { external: { google: false } } }),
    );
    await button(page, "Log in").click();
    await expect(page.getByText(/Google sign-in is not enabled/)).toBeVisible();
    await expect(button(page, "Continue with Google")).toHaveCount(0);
    await expect(page.getByLabel("Email")).toBeEnabled();
  });
  test("closing Google permits retry and preserves the open PDF", async ({
    page,
    context,
  }) => {
    await page.goto("/features/text-to-pdf");
    await page
      .locator("#paste-content")
      .fill("Assistant:\nKeep this document open.");
    await button(page, "Import pasted content").click();
    const documentText = page
      .frameLocator('iframe[title="Live document preview"]')
      .getByText("Keep this document open.");
    await expect(documentText).toBeVisible();
    await button(page, "Log in").click();
    await context.route(
      host + "/auth/v1/authorize**",
      (route) => route.fulfill({ contentType: "text/html", body: "Provider" }),
      { times: 1 },
    );
    const opened = context.waitForEvent("page");
    await button(page, "Continue with Google").click();
    const provider = await opened;
    await expect(provider.getByText("Provider")).toBeVisible();
    await button(page, "Continue with Google").click();
    expect(context.pages()).toHaveLength(2);
    await provider.close();
    await expect(page.getByRole("dialog")).toContainText("try Google again");
    const retry = context.waitForEvent("page");
    await button(page, "Continue with Google").click();
    await expect(
      (await retry).getByText("Signed in", { exact: true }),
    ).toBeVisible();
    await expect(button(page, "Account")).toBeVisible();
    await expect(documentText).toBeVisible();
    await button(page, "Account").click();
    await button(page, "Log out").click();
    await expect(button(page, "Log in")).toBeVisible();
    await expect(documentText).toBeVisible();
  });

  test("Google callback updates original tab without navigating away", async ({
    page,
    context,
  }) => {
    await button(page, "Log in").click();
    const tab = context.waitForEvent("page");
    await button(page, "Continue with Google").click();
    await expect(
      (await tab).getByText("Signed in", { exact: true }),
    ).toBeVisible();
    await expect(button(page, "Account")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test("an unconfigured site keeps guest imports available without requesting credentials", async ({
  page,
}) => {
  test.skip(!!process.env.NEXT_PUBLIC_SUPABASE_URL, "Only for a guest build");
  await page.goto("/");
  await button(page, "Log in").click();
  await expect(page.getByRole("dialog")).toContainText("as a guest");
  await expect(page.getByRole("dialog").locator("input")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button(page, "Import conversation")).toBeVisible();
});
