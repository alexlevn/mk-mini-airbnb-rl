import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";

// Minimal valid 1x1 PNG image so E2E avoids committing binary fixture files.
const VALID_PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

async function registerViaUi(
  page: Page,
  params: { fullName: string; email: string; password: string },
): Promise<void> {
  await page.goto("/auth/register");
  await page.getByLabel("Full name").fill(params.fullName);
  await page.getByLabel("Email").fill(params.email);
  await page.getByLabel("Password").fill(params.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");
}

async function expectLoadedImage(imageLocator: Locator): Promise<string> {
  await expect(imageLocator).toBeVisible();
  await expect(imageLocator).toHaveAttribute(
    "src",
    new RegExp(`^${E2E_API_BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/uploads/avatars/`),
  );
  const resolvedSrc = (await imageLocator.getAttribute("src")) ?? "";

  await expect
    .poll(
      async () =>
        imageLocator.evaluate((element) => {
          if (!(element instanceof HTMLImageElement)) {
            return 0;
          }
          return element.complete ? element.naturalWidth : 0;
        }),
      {
        timeout: 5_000,
        message: "Expected uploaded avatar image to load with naturalWidth > 0",
      },
    )
    .toBeGreaterThan(0);

  return resolvedSrc;
}

test.describe("Web profile, avatar upload, and Guest/Host mode switching", () => {
  test("AC-P0-1.3: edits profile fields, uploads a valid PNG avatar, verifies image load and persistence across reload", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-profile-p013");
    const initialFullName = "Jordan Traveler";
    const updatedFullName = "Jordan Rivera";
    const updatedPhone = "+1 555 010 2027";
    const updatedBio =
      "Weekend traveler and attentive host who enjoys quiet neighborhood stays.";

    await page.setViewportSize({ width: 1280, height: 900 });
    await registerViaUi(page, {
      fullName: initialFullName,
      email,
      password: "Password123!",
    });

    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Profile" })
      .click();
    await expect(page).toHaveURL("/profile");

    await expect(page.getByLabel("Email")).toHaveValue(email);
    await page.getByLabel("Full name").fill(updatedFullName);
    await page.getByLabel("Phone").fill(updatedPhone);
    await page.getByLabel("Bio").fill(updatedBio);

    const saveResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Save changes" }).click();
    const saveResponse = await saveResponsePromise;
    expect(saveResponse.status()).toBe(200);

    await expect(page.locator("form").getByRole("status")).toContainText(
      "Profile updated.",
    );

    const uploadResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/avatar") &&
        response.request().method() === "POST",
    );
    await page.getByLabel("Upload avatar").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: VALID_PNG_1X1,
    });
    const uploadResponse = await uploadResponsePromise;
    expect(uploadResponse.status()).toBe(200);

    await expect(
      page
        .getByRole("region", { name: "Profile photo" })
        .getByRole("status"),
    ).toContainText("Avatar updated.");

    const profileAvatar = page
      .getByRole("main")
      .getByRole("img", { name: `${updatedFullName} avatar` });
    const avatarSrc = await expectLoadedImage(profileAvatar);

    const imageFetchResponse = await page.request.get(avatarSrc);
    expect(imageFetchResponse.status()).toBe(200);

    await page.reload();
    await expect(page.getByLabel("Full name")).toHaveValue(updatedFullName);
    await expect(page.getByLabel("Phone")).toHaveValue(updatedPhone);
    await expect(page.getByLabel("Bio")).toHaveValue(updatedBio);

    const reloadedAvatarSrc = await expectLoadedImage(
      page
        .getByRole("main")
        .getByRole("img", { name: `${updatedFullName} avatar` }),
    );
    expect(reloadedAvatarSrc).toBe(avatarSrc);
  });

  test("AC-P0-1.4: rejects fake PNG uploads with 400 and switches Guest <-> Host while preserving profile and session", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-profile-p014");
    const fullName = "Casey Host";
    const phone = "+1 555 019 4400";
    const bio = "Hosting cozy city apartments and traveling on weekends.";

    await page.setViewportSize({ width: 1280, height: 900 });
    await registerViaUi(page, {
      fullName,
      email,
      password: "Password123!",
    });

    await page.goto("/profile");

    await page.getByLabel("Phone").fill(phone);
    await page.getByLabel("Bio").fill(bio);
    const saveResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Save changes" }).click();
    expect((await saveResponsePromise).status()).toBe(200);

    const validUploadPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/avatar") &&
        response.request().method() === "POST",
    );
    await page.getByLabel("Upload avatar").setInputFiles({
      name: "valid-avatar.png",
      mimeType: "image/png",
      buffer: VALID_PNG_1X1,
    });
    expect((await validUploadPromise).status()).toBe(200);

    const avatarSrc = await expectLoadedImage(
      page.getByRole("main").getByRole("img", { name: `${fullName} avatar` }),
    );

    // Spoofed PNG extension with plain text bytes must be rejected by server magic-byte validation.
    const invalidUploadPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/avatar") &&
        response.request().method() === "POST",
    );
    await page.getByLabel("Upload avatar").setInputFiles({
      name: "spoofed.png",
      mimeType: "image/png",
      buffer: Buffer.from("this is plain text pretending to be a png"),
    });
    const invalidUploadResponse = await invalidUploadPromise;
    expect(invalidUploadResponse.status()).toBe(400);

    await expect(
      page
        .getByRole("region", { name: "Profile photo" })
        .getByRole("alert"),
    ).toContainText("Only JPEG, PNG, and WebP images are supported.");

    const toHostPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Host" }).click();
    expect((await toHostPromise).status()).toBe(200);

    await expect(
      page.getByRole("button", { name: "Switch to Guest" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Host mode" }),
    ).toBeVisible();

    const hostHubLink = page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Host Hub" });
    await expect(hostHubLink).toBeVisible();

    await hostHubLink.click();
    await expect(page).toHaveURL("/host");
    await expect(
      page.getByRole("heading", { name: "Host Workspace" }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText(fullName);
    await expect(page.getByRole("main")).toContainText("Host mode active");
    const hostAvatarSrc = await expectLoadedImage(
      page.getByRole("main").getByRole("img", { name: `${fullName} avatar` }),
    );
    expect(hostAvatarSrc).toBe(avatarSrc);

    await page.reload();
    await expect(page).toHaveURL("/host");
    await expect(
      page.getByRole("button", { name: "Switch to Guest" }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText("Host mode active");

    const toGuestPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Guest" }).click();
    expect((await toGuestPromise).status()).toBe(200);

    await expect(page).toHaveURL("/");
    await expect(
      page.getByRole("button", { name: "Switch to Host" }),
    ).toBeVisible();

    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Profile" })
      .click();
    await expect(page).toHaveURL("/profile");

    await expect(page.getByLabel("Full name")).toHaveValue(fullName);
    await expect(page.getByLabel("Phone")).toHaveValue(phone);
    await expect(page.getByLabel("Bio")).toHaveValue(bio);
    const finalAvatarSrc = await expectLoadedImage(
      page.getByRole("main").getByRole("img", { name: `${fullName} avatar` }),
    );
    expect(finalAvatarSrc).toBe(avatarSrc);
  });

  test("mobile 375px profile save handles network failure with >= 40px Retry, no horizontal overflow, and recovers", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-profile-mobile");
    const initialName = "Morgan Mobile";
    const updatedName = "Morgan Updated";
    const updatedPhone = "+1 555 014 8800";
    const updatedBio = "Saved cleanly after retrying on a mobile viewport.";

    await page.setViewportSize({ width: 375, height: 812 });
    await registerViaUi(page, {
      fullName: initialName,
      email,
      password: "Password123!",
    });

    await page.goto("/profile");
    await page.getByLabel("Full name").fill(updatedName);
    await page.getByLabel("Phone").fill(updatedPhone);
    await page.getByLabel("Bio").fill(updatedBio);

    await page.route("**/api/v1/profile", async (route) => {
      await route.abort("failed");
    });

    await page.getByRole("button", { name: "Save changes" }).click();

    // Scope alert lookup to the form so Next.js #__next-route-announcer__ is never matched.
    const formAlert = page.locator("form").getByRole("alert");
    await expect(formAlert).toBeVisible();
    await expect(formAlert).toContainText(
      "Unable to reach the local Mini-airbnb API",
    );

    const retryButton = page
      .locator("form")
      .getByRole("button", { name: "Retry" });
    await expect(retryButton).toBeVisible();
    const retryBox = await retryButton.boundingBox();
    expect(retryBox).not.toBeNull();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);

    await page.unroute("**/api/v1/profile");

    const retryResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile") &&
        response.request().method() === "PATCH",
    );
    await retryButton.click();
    expect((await retryResponsePromise).status()).toBe(200);

    await expect(page.locator("form").getByRole("status")).toContainText(
      "Profile updated.",
    );

    await page.reload();
    await expect(page.getByLabel("Full name")).toHaveValue(updatedName);
    await expect(page.getByLabel("Phone")).toHaveValue(updatedPhone);
    await expect(page.getByLabel("Bio")).toHaveValue(updatedBio);
  });
});
