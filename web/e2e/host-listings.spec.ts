import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";
const LISTING_PHOTO_URL_RE = new RegExp(
  `^${E2E_API_BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/uploads/listings/`,
);

// Minimal valid 1x1 PNG buffers so E2E avoids committing binary fixture files.
const VALID_PNG_A = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);
const VALID_PNG_B = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

async function registerAndSwitchToHost(
  page: Page,
  params: { fullName: string; email: string; password: string },
): Promise<void> {
  await page.goto("/auth/register");
  await page.getByLabel("Full name").fill(params.fullName);
  await page.getByLabel("Email").fill(params.email);
  await page.getByLabel("Password").fill(params.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/");

  const switchModePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/profile/mode") &&
      response.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Switch to Host" }).click();
  expect((await switchModePromise).status()).toBe(200);

  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Host Hub" })
    .click();
  await expect(page).toHaveURL("/host");
}

async function expectLoadedListingPhoto(imageLocator: Locator): Promise<string> {
  await expect(imageLocator).toBeVisible();
  await expect(imageLocator).toHaveAttribute("src", LISTING_PHOTO_URL_RE);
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
        message: "Expected listing photo to load with naturalWidth > 0",
      },
    )
    .toBeGreaterThan(0);

  return resolvedSrc;
}

test.describe("Host listing editor, photo gallery, and publication workflow", () => {
  test("AC-P0-2.1 & AC-P0-2.2: creates draft, enforces publish photo gate, manages cover/order/delete, publishes and unlists with privacy", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-host-listing");
    const title = `Sunlit Harbor Loft ${randomUUID().slice(0, 6)}`;
    const privateAddress = "742 Evergreen Terrace, Apt 9C";
    const privateCheckIn = "Keypad code 8421 at side garden gate.";

    await page.setViewportSize({ width: 1280, height: 900 });
    await registerAndSwitchToHost(page, {
      fullName: "Avery Host",
      email,
      password: "Password123!",
    });

    await page.getByRole("link", { name: "Create listing" }).click();
    await expect(page).toHaveURL("/host/listings/new");

    await page.getByLabel("Title").fill(title);
    await page
      .getByLabel("Description")
      .fill("Bright harbor-view loft with workspace and private balcony.");
    await page.getByLabel("Property type").selectOption("apartment");
    await page.getByLabel("City").fill("Seattle");
    await page.getByLabel("Neighborhood").fill("Belltown");
    await page.getByLabel("Full street address").fill(privateAddress);
    await page.getByLabel("Check-in instructions").fill(privateCheckIn);
    await page
      .getByLabel("House rules")
      .fill("Quiet hours after 10 PM. No smoking indoors.");
    await page.getByLabel("Max guests").fill("4");
    await page.getByLabel("Bedrooms").fill("2");
    await page.getByLabel("Beds").fill("2");
    await page.getByLabel("Bathrooms").fill("1.5");
    await page.getByLabel("Wi-Fi").check();
    await page.getByLabel("Kitchen").check();
    await page.getByLabel("Nightly price (USD)").fill("145.50");
    await page.getByLabel("Cleaning fee (USD)").fill("35");
    await page.getByLabel("Minimum nights").fill("2");
    await page.getByLabel("Cancellation policy").selectOption("moderate");

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/host/listings") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Save draft" }).click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);

    await expect(page).toHaveURL(/\/host\/listings\/[^/]+\/edit$/);

    const statusRegion = page.getByRole("region", {
      name: "Listing publication status",
    });
    const photosRegion = page.getByRole("region", {
      name: "Listing photos",
    });

    await expect(statusRegion).toContainText("Draft");

    // Publishing with zero photos must be rejected by server with 400 and keep Draft status.
    const blockedPublishPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/status$/.test(response.url()) &&
        response.request().method() === "PATCH",
    );
    await statusRegion.getByRole("button", { name: "Publish listing" }).click();
    const blockedPublishResponse = await blockedPublishPromise;
    expect(blockedPublishResponse.status()).toBe(400);

    await expect(statusRegion.getByRole("alert")).toContainText(
      "At least 1 listing photo",
    );
    await expect(statusRegion).toContainText("Draft");

    // Upload 2 valid PNG photos sequentially.
    const uploadFirstPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/photos$/.test(response.url()) &&
        response.request().method() === "POST",
    );
    await photosRegion.getByLabel("Upload photos").setInputFiles([
      { name: "living-room.png", mimeType: "image/png", buffer: VALID_PNG_A },
      { name: "bedroom.png", mimeType: "image/png", buffer: VALID_PNG_B },
    ]);
    expect((await uploadFirstPromise).status()).toBe(201);

    await expect(photosRegion).toContainText("2 / 15 photos");

    const photoCard1 = photosRegion.getByRole("article", {
      name: "Listing photo 1",
    });
    const photoCard2 = photosRegion.getByRole("article", {
      name: "Listing photo 2",
    });
    const initialFirstSrc = await expectLoadedListingPhoto(
      photoCard1.getByRole("img"),
    );
    const initialSecondSrc = await expectLoadedListingPhoto(
      photoCard2.getByRole("img"),
    );
    expect(initialFirstSrc).not.toBe(initialSecondSrc);
    await expect(photoCard1).toContainText("Cover");

    // Promote second photo as cover and verify persistence across reload.
    const setCoverPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/photos\/[^/]+\/cover$/.test(
          response.url(),
        ) && response.request().method() === "PATCH",
    );
    await photoCard2.getByRole("button", { name: "Set as cover" }).click();
    expect((await setCoverPromise).status()).toBe(200);

    await expect(photoCard1).toContainText("Cover");
    await expect(photoCard1.getByRole("img")).toHaveAttribute(
      "src",
      initialSecondSrc,
    );

    await page.reload();
    const reloadedPhotosRegion = page.getByRole("region", {
      name: "Listing photos",
    });
    const reloadedCard1 = reloadedPhotosRegion.getByRole("article", {
      name: "Listing photo 1",
    });
    await expect(reloadedCard1).toContainText("Cover");
    await expect(reloadedCard1.getByRole("img")).toHaveAttribute(
      "src",
      initialSecondSrc,
    );

    // Reorder photos, then remove the second photo.
    const reorderPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/photos\/order$/.test(
          response.url(),
        ) && response.request().method() === "PUT",
    );
    await reloadedCard1.getByRole("button", { name: "Move later" }).click();
    expect((await reorderPromise).status()).toBe(200);
    await expect(reloadedCard1.getByRole("img")).toHaveAttribute(
      "src",
      initialFirstSrc,
    );

    const reloadedCard2 = reloadedPhotosRegion.getByRole("article", {
      name: "Listing photo 2",
    });
    const deletePhotoPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/photos\/[^/]+$/.test(
          response.url(),
        ) && response.request().method() === "DELETE",
    );
    await reloadedCard2.getByRole("button", { name: "Remove" }).click();
    expect((await deletePhotoPromise).status()).toBe(200);
    await expect(reloadedPhotosRegion).toContainText("1 / 15 photos");

    // Publish listing now that all requirements including photos are satisfied.
    const publishPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/status$/.test(response.url()) &&
        response.request().method() === "PATCH",
    );
    await page
      .getByRole("region", { name: "Listing publication status" })
      .getByRole("button", { name: "Publish listing" })
      .click();
    expect((await publishPromise).status()).toBe(200);
    await expect(
      page.getByRole("region", { name: "Listing publication status" }),
    ).toContainText("Published");

    // Return to /host and verify dashboard card + public /api/v1/listings privacy.
    await page.getByRole("link", { name: "Back to Host Workspace" }).click();
    await expect(page).toHaveURL("/host");

    const listingCard = page.getByRole("article", { name: title });
    await expect(listingCard).toBeVisible();
    await expect(listingCard).toContainText("$145.50 / night");
    await expect(listingCard).toContainText("Published");
    await expectLoadedListingPhoto(listingCard.getByRole("img"));

    const publicAfterPublish = await page.request.get(
      `${E2E_API_BASE_URL}/api/v1/listings`,
    );
    expect(publicAfterPublish.status()).toBe(200);
    const publicBody = (await publicAfterPublish.json()) as {
      listings: Array<Record<string, unknown>>;
    };
    const publishedMatch = publicBody.listings.find(
      (item) => item.title === title,
    );
    expect(publishedMatch).toBeDefined();
    expect(Array.isArray(publishedMatch?.photos)).toBe(true);
    expect((publishedMatch?.photos as unknown[]).length).toBe(1);
    expect("full_address" in (publishedMatch ?? {})).toBe(false);
    expect("check_in_instructions" in (publishedMatch ?? {})).toBe(false);

    // Unlist from /host dashboard and verify removal from GET /api/v1/listings.
    const unlistPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/status$/.test(response.url()) &&
        response.request().method() === "PATCH",
    );
    await listingCard.getByRole("button", { name: "Unlist" }).click();
    expect((await unlistPromise).status()).toBe(200);
    await expect(listingCard).toContainText("Unlisted");

    const publicAfterUnlist = await page.request.get(
      `${E2E_API_BASE_URL}/api/v1/listings`,
    );
    expect(publicAfterUnlist.status()).toBe(200);
    const unlistedBody = (await publicAfterUnlist.json()) as {
      listings: Array<Record<string, unknown>>;
    };
    expect(
      unlistedBody.listings.some((item) => item.title === title),
    ).toBe(false);
  });

  test("mobile 375x812: host dashboard and listing editor have no horizontal overflow and recover via >= 40px Retry", async ({
    page,
  }) => {
    const email = uniqueEmail("e2e-host-mobile");
    const initialTitle = `Mobile Studio ${randomUUID().slice(0, 6)}`;
    const updatedTitle = `Mobile Studio Updated ${randomUUID().slice(0, 6)}`;

    await page.setViewportSize({ width: 375, height: 812 });
    await registerAndSwitchToHost(page, {
      fullName: "Taylor Mobile",
      email,
      password: "Password123!",
    });

    const hostOverflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(hostOverflowPx).toBeLessThanOrEqual(0);

    await page.getByRole("link", { name: "Create listing" }).click();
    await expect(page).toHaveURL("/host/listings/new");

    await page.getByLabel("Title").fill(initialTitle);
    await page.getByLabel("Description").fill("Compact urban studio.");
    await page.getByLabel("City").fill("Portland");
    await page.getByLabel("Neighborhood").fill("Pearl District");
    await page.getByLabel("Full street address").fill("100 NW 10th Ave");
    await page.getByLabel("Nightly price (USD)").fill("95");

    const createPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/host/listings") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Save draft" }).click();
    expect((await createPromise).status()).toBe(201);
    await expect(page).toHaveURL(/\/host\/listings\/[^/]+\/edit$/);

    const editorOverflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(editorOverflowPx).toBeLessThanOrEqual(0);

    await page.getByLabel("Title").fill(updatedTitle);

    await page.route("**/api/v1/host/listings/*", async (route) => {
      if (route.request().method() === "PATCH") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await page.getByRole("button", { name: "Save changes" }).click();

    // Scope alert lookup to <form> so Next.js #__next-route-announcer__ is never matched.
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

    await page.unroute("**/api/v1/host/listings/*");

    const retrySavePromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+$/.test(response.url()) &&
        response.request().method() === "PATCH",
    );
    await retryButton.click();
    expect((await retrySavePromise).status()).toBe(200);

    await expect(page.locator("form").getByRole("status")).toContainText(
      "Listing changes saved.",
    );

    await page.reload();
    await expect(page.getByLabel("Title")).toHaveValue(updatedTitle);
  });
});
