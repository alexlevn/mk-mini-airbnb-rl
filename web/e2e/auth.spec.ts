import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";
const E2E_WEB_BASE_URL = "http://127.0.0.1:23318";
const MAILPIT_API_BASE_URL = "http://127.0.0.1:18414";

interface MailpitAddress {
  Address: string;
}

interface MailpitMessageSummary {
  ID: string;
  To?: MailpitAddress[];
}

interface MailpitMessagesResponse {
  messages?: MailpitMessageSummary[];
}

interface MailpitMessageDetail {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

async function seedAccountViaApi(
  request: APIRequestContext,
  params: { fullName: string; email: string; password: string },
): Promise<void> {
  const response = await request.post(`${E2E_API_BASE_URL}/api/v1/auth/register`, {
    data: {
      full_name: params.fullName,
      email: params.email,
      password: params.password,
    },
  });
  expect(response.status()).toBe(201);
}

async function waitForResetEmail(
  request: APIRequestContext,
  recipientEmail: string,
): Promise<MailpitMessageDetail> {
  const targetEmail = recipientEmail.toLowerCase();
  let matchedMessageId: string | null = null;

  await expect
    .poll(
      async () => {
        const listResponse = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages`,
        );
        if (!listResponse.ok()) {
          return null;
        }
        const payload = (await listResponse.json()) as MailpitMessagesResponse;
        const found = (payload.messages ?? []).find((message) =>
          (message.To ?? []).some(
            (recipient) => recipient.Address.toLowerCase() === targetEmail,
          ),
        );
        matchedMessageId = found?.ID ?? null;
        return matchedMessageId;
      },
      {
        timeout: 5_000,
        message: `Expected password reset email in Mailpit for ${targetEmail}`,
      },
    )
    .not.toBeNull();

  const detailResponse = await request.get(
    `${MAILPIT_API_BASE_URL}/api/v1/message/${matchedMessageId}`,
  );
  expect(detailResponse.ok()).toBe(true);
  return (await detailResponse.json()) as MailpitMessageDetail;
}

test.describe("Web authentication and password recovery", () => {
  test("AC-P0-1.1: registers, persists across reload, signs out cleanly, rejects duplicate email (409), and signs back in", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-auth-p011");
    const fullName = "Taylor Guest";
    const password = "Password123!";

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/auth/register");

    await page.getByLabel("Full name").fill(fullName);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL("/");
    const sessionCard = page.getByRole("region", {
      name: `Signed in as ${fullName}`,
    });
    await expect(sessionCard).toBeVisible();
    await expect(sessionCard.getByText("Guest", { exact: true })).toBeVisible();

    // Reloading must preserve the HttpOnly session cookie across SSR renders.
    await page.reload();
    await expect(sessionCard).toBeVisible();
    await expect(sessionCard.getByText("Guest", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(
      page.getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible();

    await page.reload();
    await expect(sessionCard).toBeHidden();
    await expect(
      page.getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible();

    const meAfterSignOut = await page.request.get(
      `${E2E_API_BASE_URL}/api/v1/auth/me`,
    );
    expect(meAfterSignOut.status()).toBe(401);

    // Case-insensitive duplicate email registration must fail with 409.
    await page.goto("/auth/register");
    await page.getByLabel("Full name").fill("Duplicate User");
    await page.getByLabel("Email").fill(email.toUpperCase());
    await page.getByLabel("Password").fill(password);

    const duplicateRegisterResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/auth/register") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Create account" }).click();
    const duplicateRegisterResponse = await duplicateRegisterResponsePromise;
    expect(duplicateRegisterResponse.status()).toBe(409);

    const registerFormAlert = page.locator("form").getByRole("alert");
    await expect(registerFormAlert).toContainText(
      "An account with this email already exists.",
    );

    // Existing user can sign back in with the original credentials.
    await page.goto("/auth/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL("/");
    await expect(sessionCard).toBeVisible();
    await expect(sessionCard.getByText("Guest", { exact: true })).toBeVisible();
  });

  test("AC-P0-1.2: resets password via Mailpit link, invalidates old password, and rejects token reuse", async ({
    page,
    request,
  }) => {
    const email = uniqueEmail("e2e-reset-p012");
    const fullName = "Jordan Reset";
    const oldPassword = "OldPassword123!";
    const newPassword = "NewPassword456!";

    await seedAccountViaApi(request, {
      fullName,
      email,
      password: oldPassword,
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/auth/forgot-password");

    await page.getByLabel("Email").fill(email);
    await page
      .getByRole("button", { name: "Send reset instructions" })
      .click();

    const statusBanner = page.locator("form").getByRole("status");
    await expect(statusBanner).toBeVisible();
    await expect(statusBanner).toContainText(
      "password reset instructions have been sent",
    );
    await expect(
      statusBanner.getByRole("link", { name: "Enter reset code" }),
    ).toBeVisible();

    const emailDetail = await waitForResetEmail(request, email);
    const codeMatch = emailDetail.Text.match(/Reset code:\s*([a-f0-9]{32})/i);
    expect(codeMatch).not.toBeNull();
    const resetCode = codeMatch?.[1] ?? "";

    const expectedResetUrl = `${E2E_WEB_BASE_URL}/auth/reset-password?token=${resetCode}`;
    expect(emailDetail.Text).toContain(expectedResetUrl);
    expect(emailDetail.HTML).toContain(expectedResetUrl);

    // Open the Mailpit link directly so the reset code field is pre-filled from ?token=.
    await page.goto(expectedResetUrl);
    await expect(page.getByLabel("Reset code")).toHaveValue(resetCode);

    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Confirm new password", { exact: true })
      .fill(newPassword);
    await page.getByRole("button", { name: "Reset password" }).click();

    const resetSuccess = page.getByRole("status");
    await expect(resetSuccess).toBeVisible();
    await expect(resetSuccess).toContainText("Your password has been reset");

    await resetSuccess.getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/auth/login");

    // Old password must be rejected after reset.
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(oldPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("form").getByRole("alert")).toContainText(
      "Invalid email or password.",
    );

    // New password must succeed.
    await page.getByLabel("Password").fill(newPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/");
    await expect(
      page.getByRole("region", { name: `Signed in as ${fullName}` }),
    ).toBeVisible();

    // Entering the same one-time code manually a second time must fail with 409.
    await page.goto("/auth/reset-password");
    await page.getByLabel("Reset code").fill(resetCode);
    await page
      .getByLabel("New password", { exact: true })
      .fill("AnotherPass789!");
    await page
      .getByLabel("Confirm new password", { exact: true })
      .fill("AnotherPass789!");

    const reuseResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/auth/reset-password") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Reset password" }).click();
    const reuseResponse = await reuseResponsePromise;
    expect(reuseResponse.status()).toBe(409);

    await expect(page.locator("form").getByRole("alert")).toContainText(
      "already been used",
    );
  });

  test("mobile 375px login handles network failure with >= 40px Retry and recovers", async ({
    page,
    request,
  }) => {
    const email = uniqueEmail("e2e-retry-mobile");
    const fullName = "Morgan Retry";
    const password = "Password123!";

    await seedAccountViaApi(request, {
      fullName,
      email,
      password,
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/auth/login");

    await page.route("**/api/v1/auth/login", async (route) => {
      await route.abort("failed");
    });

    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();

    // Scope alert queries to the form so Next.js #__next-route-announcer__ is never matched.
    const formAlert = page.locator("form").getByRole("alert");
    await expect(formAlert).toBeVisible();
    await expect(formAlert).toContainText("Unable to reach the local Mini-airbnb API");

    const retryButton = page.locator("form").getByRole("button", { name: "Retry" });
    await expect(retryButton).toBeVisible();
    const retryBox = await retryButton.boundingBox();
    expect(retryBox).not.toBeNull();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);

    await page.unroute("**/api/v1/auth/login");
    await retryButton.click();

    await expect(page).toHaveURL("/");
    await expect(
      page.getByRole("region", { name: `Signed in as ${fullName}` }),
    ).toBeVisible();
  });
});
