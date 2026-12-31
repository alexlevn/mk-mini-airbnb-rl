import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequest,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";
const E2E_WEB_BASE_URL = "http://127.0.0.1:23318";
const MAILPIT_API_BASE_URL = "http://127.0.0.1:18414";
const MAILPIT_LIST_LIMIT = 500;
const MAILPIT_POLL_TIMEOUT_MS = 5_000;
const IMAGE_LOAD_POLL_TIMEOUT_MS = 5_000;
const TAG_UUID_LENGTH = 8;
const FUTURE_MONTH_OFFSET = 1;
const EXPIRY_ADVANCE_MS = 25 * 60 * 60 * 1000;
const INITIAL_NIGHTLY_PRICE_CENTS = 15_000;
const INITIAL_CLEANING_FEE_CENTS = 2_500;
const RAISED_NIGHTLY_PRICE_CENTS = 24_000;
const RAISED_CLEANING_FEE_CENTS = 6_000;
const DESKTOP_VIEWPORT = { width: 1280, height: 900 } as const;
const TEST_PASSWORD = "Password123!";
const ESCAPED_API_BASE_URL = E2E_API_BASE_URL.replace(
  /[.*+?^${}()|[\]\\]/g,
  "\\$&",
);
const AVATAR_PHOTO_URL_RE = new RegExp(
  `^${ESCAPED_API_BASE_URL}/uploads/avatars/`,
);
const LISTING_PHOTO_URL_RE = new RegExp(
  `^${ESCAPED_API_BASE_URL}/uploads/listings/`,
);

// Minimal valid 1x1 PNG buffers so E2E avoids committing binary fixtures.
const VALID_PNG_A = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);
const VALID_PNG_B = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const UTC_DISPLAY_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

interface MailpitAddress {
  Address: string;
}

interface MailpitMessageSummary {
  ID: string;
  Subject?: string;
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

function uniqueTag(): string {
  return randomUUID().slice(0, TAG_UUID_LENGTH);
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

function getUtcMonthOffset(deltaMonths: number): string {
  const now = new Date();
  const totalMonths =
    now.getUTCFullYear() * 12 + now.getUTCMonth() + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = totalMonths - year * 12 + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function formatUtcIsoDate(isoDate: string): string {
  const [yearStr, monthStr, dayStr] = isoDate.split("-");
  const date = new Date(
    Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr)),
  );
  return UTC_DISPLAY_DATE_FORMATTER.format(date);
}

async function createAccountContext(
  apiRequest: APIRequest,
  trackedContexts: APIRequestContext[],
  params: {
    fullName: string;
    email: string;
    password: string;
    switchToHost?: boolean;
  },
): Promise<APIRequestContext> {
  const ctx = await apiRequest.newContext({
    baseURL: E2E_API_BASE_URL,
  });
  // Track immediately so afterEach always disposes the context even if setup fails.
  trackedContexts.push(ctx);

  const registerRes = await ctx.post("/api/v1/auth/register", {
    data: {
      full_name: params.fullName,
      email: params.email,
      password: params.password,
    },
  });
  expect(registerRes.status()).toBe(201);

  if (params.switchToHost) {
    const modeRes = await ctx.patch("/api/v1/profile/mode", {
      data: { active_mode: "host" },
    });
    expect(modeRes.status()).toBe(200);
  }

  return ctx;
}

async function signInViaUi(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto("/auth/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function expectLoadedImage(
  imageLocator: Locator,
  expectedSrcPattern: RegExp,
): Promise<string> {
  await expect(imageLocator).toBeVisible();
  await expect(imageLocator).toHaveAttribute("src", expectedSrcPattern);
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
        timeout: IMAGE_LOAD_POLL_TIMEOUT_MS,
        message: "Expected uploaded image to finish loading with naturalWidth > 0",
      },
    )
    .toBeGreaterThan(0);

  return resolvedSrc;
}

async function waitForMailpitMessageMatching(
  request: APIRequestContext,
  recipientEmail: string,
  expectedSubstring: string,
): Promise<MailpitMessageDetail> {
  const targetEmail = recipientEmail.toLowerCase();
  let matchedDetail: MailpitMessageDetail | null = null;

  await expect
    .poll(
      async () => {
        // Request a high limit so parallel E2E runs cannot push matching emails off page 1.
        const listRes = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages?limit=${MAILPIT_LIST_LIMIT}`,
        );
        if (!listRes.ok()) {
          return false;
        }
        const payload = (await listRes.json()) as MailpitMessagesResponse;
        const matched = (payload.messages ?? []).filter((message) =>
          (message.To ?? []).some(
            (recipient) => recipient.Address.toLowerCase() === targetEmail,
          ),
        );

        for (const summary of matched) {
          const detailRes = await request.get(
            `${MAILPIT_API_BASE_URL}/api/v1/message/${summary.ID}`,
          );
          if (!detailRes.ok()) {
            continue;
          }
          const detail = (await detailRes.json()) as MailpitMessageDetail;
          const combined = `${detail.Subject}\n${detail.Text}\n${detail.HTML}`;
          if (combined.includes(expectedSubstring)) {
            matchedDetail = detail;
            return true;
          }
        }
        return false;
      },
      {
        timeout: MAILPIT_POLL_TIMEOUT_MS,
        message: `Expected Mailpit email for ${targetEmail} containing "${expectedSubstring}"`,
      },
    )
    .toBe(true);

  if (!matchedDetail) {
    throw new Error(`No matched Mailpit message for ${targetEmail}`);
  }
  return matchedDetail;
}

async function seedPublishedListing(
  hostCtx: APIRequestContext,
  params: {
    title: string;
    city: string;
    neighborhood: string;
    fullAddress: string;
    checkInInstructions: string;
  },
): Promise<string> {
  const createRes = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Quiet bright loft with dedicated desk, full kitchen, and terrace.",
      property_type: "apartment",
      city: params.city,
      neighborhood: params.neighborhood,
      full_address: params.fullAddress,
      check_in_instructions: params.checkInInstructions,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "workspace"],
      nightly_price_cents: INITIAL_NIGHTLY_PRICE_CENTS,
      cleaning_fee_cents: INITIAL_CLEANING_FEE_CENTS,
      min_nights: 2,
      cancellation_policy: "flexible",
    },
  });
  expect(createRes.status()).toBe(201);
  const created = (await createRes.json()) as { listing: { id: string } };
  const listingId = created.listing.id;

  const uploadRes = await hostCtx.post(
    `/api/v1/host/listings/${listingId}/photos`,
    {
      multipart: {
        photo: {
          name: "cover.png",
          mimeType: "image/png",
          buffer: VALID_PNG_A,
        },
        caption: "Sunlit living area",
      },
    },
  );
  expect(uploadRes.status()).toBe(201);

  const publishRes = await hostCtx.patch(
    `/api/v1/host/listings/${listingId}/status`,
    {
      data: { status: "published" },
    },
  );
  expect(publishRes.status()).toBe(200);

  return listingId;
}

async function createPendingBooking(
  guestCtx: APIRequestContext,
  params: {
    listingId: string;
    checkIn: string;
    checkOut: string;
    guestsCount?: number;
    guestNote?: string;
  },
): Promise<string> {
  const bookingResponse = await guestCtx.post("/api/v1/bookings", {
    data: {
      listing_id: params.listingId,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests_count: params.guestsCount ?? 2,
      guest_note: params.guestNote ?? null,
    },
  });
  expect(bookingResponse.status()).toBe(201);
  const body = (await bookingResponse.json()) as { booking: { id: string } };
  return body.booking.id;
}

test.describe("P0 Flows 1-3 end-to-end regression (AC-P0-1.1..5.6)", () => {
  const apiContextsToDispose: APIRequestContext[] = [];
  const browserContextsToClose: BrowserContext[] = [];

  test.afterEach(async () => {
    while (browserContextsToClose.length > 0) {
      const ctx = browserContextsToClose.pop();
      if (ctx) {
        await ctx.close();
      }
    }
    while (apiContextsToDispose.length > 0) {
      const ctx = apiContextsToDispose.pop();
      if (ctx) {
        await ctx.dispose();
      }
    }
  });

  test("Flow 1 (AC-P0-1.1..1.4): registers in Guest mode, updates profile + PNG avatar, switches Host <-> Guest, signs out, and resets password via Mailpit", async ({
    page,
    request,
  }) => {
    const email = uniqueEmail("e2e-p0-f1");
    const initialName = "Devon Guest";
    const updatedName = "Devon Navarro";
    const updatedPhone = "+1 555 013 7742";
    const updatedBio =
      "Design researcher traveling between coastal cities and hosting occasionally.";
    const newPassword = "UpdatedPassword456!";

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await page.goto("/auth/register");

    await page.getByLabel("Full name").fill(initialName);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL("/");
    const initialSessionCard = page.getByRole("region", {
      name: `Signed in as ${initialName}`,
    });
    await expect(initialSessionCard).toBeVisible();
    await expect(
      initialSessionCard.getByText("Guest", { exact: true }),
    ).toBeVisible();

    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Profile" })
      .click();
    await expect(page).toHaveURL("/profile");

    await page.getByLabel("Full name").fill(updatedName);
    await page.getByLabel("Phone").fill(updatedPhone);
    await page.getByLabel("Bio").fill(updatedBio);

    const saveProfilePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Save changes" }).click();
    expect((await saveProfilePromise).status()).toBe(200);
    await expect(page.locator("form").getByRole("status")).toContainText(
      "Profile updated.",
    );

    const uploadAvatarPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/avatar") &&
        response.request().method() === "POST",
    );
    await page.getByLabel("Upload avatar").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: VALID_PNG_A,
    });
    expect((await uploadAvatarPromise).status()).toBe(200);

    const avatarSrc = await expectLoadedImage(
      page.getByRole("main").getByRole("img", { name: `${updatedName} avatar` }),
      AVATAR_PHOTO_URL_RE,
    );

    await page.reload();
    await expect(page.getByLabel("Full name")).toHaveValue(updatedName);
    await expect(page.getByLabel("Phone")).toHaveValue(updatedPhone);
    await expect(page.getByLabel("Bio")).toHaveValue(updatedBio);
    const reloadedAvatarSrc = await expectLoadedImage(
      page.getByRole("main").getByRole("img", { name: `${updatedName} avatar` }),
      AVATAR_PHOTO_URL_RE,
    );
    expect(reloadedAvatarSrc).toBe(avatarSrc);

    // Switch Guest -> Host -> Guest and confirm profile details stay intact.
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

    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Host Hub" })
      .click();
    await expect(page).toHaveURL("/host");
    await expect(
      page.getByRole("heading", { name: "Host Workspace" }),
    ).toBeVisible();

    const toGuestPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/mode") &&
        response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "Switch to Guest" }).click();
    expect((await toGuestPromise).status()).toBe(200);
    await expect(page).toHaveURL("/");

    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Profile" })
      .click();
    await expect(page).toHaveURL("/profile");
    await expect(page.getByLabel("Full name")).toHaveValue(updatedName);
    await expect(page.getByLabel("Phone")).toHaveValue(updatedPhone);
    await expect(page.getByLabel("Bio")).toHaveValue(updatedBio);
    expect(
      await expectLoadedImage(
        page
          .getByRole("main")
          .getByRole("img", { name: `${updatedName} avatar` }),
        AVATAR_PHOTO_URL_RE,
      ),
    ).toBe(avatarSrc);

    // Sign out, verify header Sign in link (exact match avoids "Sign in to save stay"), and reset password via Mailpit.
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", { name: "Sign in", exact: true }),
    ).toBeVisible();

    await page.goto("/auth/forgot-password");
    await page.getByLabel("Email").fill(email);
    await page
      .getByRole("button", { name: "Send reset instructions" })
      .click();
    await expect(page.locator("form").getByRole("status")).toContainText(
      "password reset instructions have been sent",
    );

    const resetEmail = await waitForMailpitMessageMatching(
      request,
      email,
      "Reset code:",
    );
    const codeMatch = resetEmail.Text.match(/Reset code:\s*([a-f0-9]{32})/i);
    expect(codeMatch).not.toBeNull();
    const resetCode = codeMatch?.[1] ?? "";
    expect(resetEmail.Text).toContain(
      `${E2E_WEB_BASE_URL}/auth/reset-password?token=${resetCode}`,
    );

    await page.goto(`/auth/reset-password?token=${resetCode}`);
    await expect(page.getByLabel("Reset code")).toHaveValue(resetCode);
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page
      .getByLabel("Confirm new password", { exact: true })
      .fill(newPassword);
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page.getByRole("status")).toContainText(
      "Your password has been reset",
    );

    await signInViaUi(page, email, newPassword);
    await expect(
      page.getByRole("region", { name: `Signed in as ${updatedName}` }),
    ).toBeVisible();
  });

  test("Flow 2 (AC-P0-2.1..4.3): enforces photo publish gate, promotes cover, blocks calendar dates, filters public search, and verifies detail quote & privacy", async ({
    page,
    browser,
    playwright,
  }) => {
    const tag = uniqueTag();
    const nextMonth = getUtcMonthOffset(FUTURE_MONTH_OFFSET);
    const blockedStart = `${nextMonth}-20`;
    const blockedEnd = `${nextMonth}-21`;
    const blockedStartLabel = formatUtcIsoDate(blockedStart);
    const blockedEndLabel = formatUtcIsoDate(blockedEnd);

    const hostEmail = uniqueEmail(`e2e-p0-f2-host-${tag}`);
    const city = `Cascade-${tag}`;
    const listingTitle = `Cedar View Loft ${tag}`;
    const privateAddress = `815 Hidden Cedar Ave Apt ${tag}`;
    const privateCheckIn = `Side gate keypad ${tag}-6412.`;
    const privateBlockReason = `Owner repaint ${tag}`;

    await createAccountContext(playwright.request, apiContextsToDispose, {
      fullName: "Nadia Host",
      email: hostEmail,
      password: TEST_PASSWORD,
      switchToHost: true,
    });

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, hostEmail, TEST_PASSWORD);
    await page.goto("/host/listings/new");

    await page.getByLabel("Title").fill(listingTitle);
    await page
      .getByLabel("Description")
      .fill("Sunlit architectural loft with workspace and valley view.");
    await page.getByLabel("Property type").selectOption("apartment");
    await page.getByLabel("City").fill(city);
    await page.getByLabel("Neighborhood").fill("Riverfront");
    await page.getByLabel("Full street address").fill(privateAddress);
    await page.getByLabel("Check-in instructions").fill(privateCheckIn);
    await page.getByLabel("House rules").fill("No smoking indoors.");
    await page.getByLabel("Max guests").fill("4");
    await page.getByLabel("Bedrooms").fill("2");
    await page.getByLabel("Beds").fill("2");
    await page.getByLabel("Bathrooms").fill("1.5");
    await page.getByLabel("Wi-Fi").check();
    await page.getByLabel("Workspace").check();
    await page.getByLabel("Nightly price (USD)").fill("140");
    await page.getByLabel("Cleaning fee (USD)").fill("30");
    await page.getByLabel("Minimum nights").fill("2");
    await page.getByLabel("Cancellation policy").selectOption("moderate");

    const createDraftPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/host/listings") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Save draft" }).click();
    expect((await createDraftPromise).status()).toBe(201);
    await expect(page).toHaveURL(/\/host\/listings\/[^/]+\/edit$/);

    const listingIdMatch = /\/host\/listings\/([^/]+)\/edit$/.exec(page.url());
    expect(listingIdMatch).not.toBeNull();
    const listingId = listingIdMatch?.[1] ?? "";

    const statusRegion = page.getByRole("region", {
      name: "Listing publication status",
    });
    const photosRegion = page.getByRole("region", {
      name: "Listing photos",
    });
    await expect(statusRegion).toContainText("Draft");

    // Publishing before uploading at least 1 photo must fail with 400 and keep Draft status.
    const blockedPublishPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/host/listings/${listingId}/status`) &&
        response.request().method() === "PATCH",
    );
    await statusRegion.getByRole("button", { name: "Publish listing" }).click();
    expect((await blockedPublishPromise).status()).toBe(400);
    await expect(statusRegion.getByRole("alert")).toContainText(
      "At least 1 listing photo",
    );
    await expect(statusRegion).toContainText("Draft");

    // Upload 2 valid PNGs, promote the second as cover, and publish.
    const uploadPhotosPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/host/listings/${listingId}/photos`) &&
        response.request().method() === "POST",
    );
    await photosRegion.getByLabel("Upload photos").setInputFiles([
      { name: "living.png", mimeType: "image/png", buffer: VALID_PNG_A },
      { name: "balcony.png", mimeType: "image/png", buffer: VALID_PNG_B },
    ]);
    expect((await uploadPhotosPromise).status()).toBe(201);
    await expect(photosRegion).toContainText("2 / 15 photos");

    const photoCard2 = photosRegion.getByRole("article", {
      name: "Listing photo 2",
    });
    const secondPhotoSrc = await expectLoadedImage(
      photoCard2.getByRole("img"),
      LISTING_PHOTO_URL_RE,
    );

    const setCoverPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/host\/listings\/[^/]+\/photos\/[^/]+\/cover$/.test(
          response.url(),
        ) && response.request().method() === "PATCH",
    );
    await photoCard2.getByRole("button", { name: "Set as cover" }).click();
    expect((await setCoverPromise).status()).toBe(200);

    const photoCard1 = photosRegion.getByRole("article", {
      name: "Listing photo 1",
    });
    await expect(photoCard1).toContainText("Cover");
    await expect(photoCard1.getByRole("img")).toHaveAttribute(
      "src",
      secondPhotoSrc,
    );

    const publishPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/host/listings/${listingId}/status`) &&
        response.request().method() === "PATCH",
    );
    await statusRegion.getByRole("button", { name: "Publish listing" }).click();
    expect((await publishPromise).status()).toBe(200);
    await expect(statusRegion).toContainText("Published");

    // Block two future dates on the host availability calendar.
    await page.getByRole("link", { name: "Manage calendar" }).click();
    await expect(page).toHaveURL(`/host/listings/${listingId}/calendar`);

    const calendarRegion = page.getByRole("region", {
      name: "Monthly availability calendar",
    });
    const manageRegion = page.getByRole("region", {
      name: "Manage selected dates",
    });

    const nextMonthLoadPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/host/listings/${listingId}/calendar`) &&
        response.url().includes(`month=${nextMonth}`) &&
        response.request().method() === "GET",
    );
    await calendarRegion.getByRole("button", { name: "Next month" }).click();
    expect((await nextMonthLoadPromise).status()).toBe(200);

    await calendarRegion
      .getByRole("button", { name: `${blockedStartLabel} — Available` })
      .click();
    await calendarRegion
      .getByRole("button", { name: `${blockedEndLabel} — Available` })
      .click();
    await manageRegion
      .getByLabel("Reason (optional)")
      .fill(privateBlockReason);

    const blockDatesPromise = page.waitForResponse(
      (response) =>
        response
          .url()
          .endsWith(
            `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
          ) && response.request().method() === "POST",
    );
    await manageRegion
      .getByRole("button", { name: "Block dates", exact: true })
      .click();
    expect((await blockDatesPromise).status()).toBe(200);

    await expect(
      calendarRegion.getByRole("button", {
        name: `${blockedStartLabel} — Blocked: ${privateBlockReason}`,
      }),
    ).toHaveAttribute("data-status", "blocked");
    await expect(
      calendarRegion.getByRole("button", {
        name: `${blockedEndLabel} — Blocked: ${privateBlockReason}`,
      }),
    ).toHaveAttribute("data-status", "blocked");

    // Clean unauthenticated guest browser context searches by city, dates, guests, and amenities.
    const guestBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(guestBrowserCtx);
    const guestPage = await guestBrowserCtx.newPage();

    await guestPage.goto("/");
    const exploreRegion = guestPage.getByRole("region", {
      name: "Explore stays",
    });

    await exploreRegion.getByLabel("Location or keyword").fill(city);
    await exploreRegion
      .getByLabel("Check-in", { exact: true })
      .fill(blockedStart);
    await exploreRegion
      .getByLabel("Check-out", { exact: true })
      .fill(`${nextMonth}-22`);
    const blockedSearchPromise = guestPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/listings") &&
        response.url().includes(`check_in=${blockedStart}`) &&
        response.request().method() === "GET",
    );
    await exploreRegion.getByRole("button", { name: "Search" }).click();
    expect((await blockedSearchPromise).status()).toBe(200);
    await expect(
      exploreRegion.getByRole("article", { name: listingTitle }),
    ).toBeHidden();

    // Open dates [10, 13) with 3 guests and required amenities return the published listing.
    await exploreRegion
      .getByLabel("Check-in", { exact: true })
      .fill(`${nextMonth}-10`);
    await exploreRegion
      .getByLabel("Check-out", { exact: true })
      .fill(`${nextMonth}-13`);
    await exploreRegion.getByLabel("Guests").fill("3");
    await exploreRegion.getByLabel("Wi-Fi").check();
    await exploreRegion.getByLabel("Workspace").check();

    const openSearchPromise = guestPage.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/listings") &&
        response.url().includes(`check_in=${nextMonth}-10`) &&
        response.url().includes("amenities=wifi%2Cworkspace") &&
        response.request().method() === "GET",
    );
    await exploreRegion.getByRole("button", { name: "Search" }).click();
    expect((await openSearchPromise).status()).toBe(200);

    const matchingCard = exploreRegion.getByRole("article", {
      name: listingTitle,
    });
    await expect(matchingCard).toBeVisible();
    await matchingCard.getByRole("link", { name: "View details" }).click();

    await expect(guestPage).toHaveURL(
      new RegExp(
        `/listings/${listingId}\\?check_in=${nextMonth}-10&check_out=${nextMonth}-13&guests=3`,
      ),
    );

    const galleryRegion = guestPage.getByRole("region", {
      name: "Listing photo gallery",
    });
    await expectLoadedImage(
      galleryRegion.locator("img").first(),
      LISTING_PHOTO_URL_RE,
    );

    // Verify USD quote breakdown ($140 * 3 + $30 = $450) and unavailable blocked dates on the calendar.
    const quoteCard = guestPage.getByRole("complementary");
    await expect(quoteCard.getByText("Available for your dates")).toBeVisible();
    await expect(quoteCard.getByText("$140 × 3 nights")).toBeVisible();
    await expect(quoteCard.getByText("$420", { exact: true })).toBeVisible();
    await expect(quoteCard.getByText("$30", { exact: true })).toBeVisible();
    await expect(quoteCard.getByText("$450", { exact: true })).toBeVisible();

    const calendarGrid = guestPage.getByRole("grid");
    await expect(
      calendarGrid.locator(`[data-date="${blockedStart}"]`),
    ).toHaveAttribute("data-availability", "unavailable");
    await expect(
      calendarGrid.locator(`[data-date="${blockedEnd}"]`),
    ).toHaveAttribute("data-availability", "unavailable");
    await expect(
      calendarGrid.locator(`[data-date="${nextMonth}-10"]`),
    ).toHaveAttribute("data-availability", "available");

    // Private address, check-in instructions, and host block reason must never appear on public DOM.
    const publicDomText = await guestPage.locator("body").innerText();
    expect(publicDomText).not.toContain(privateAddress);
    expect(publicDomText).not.toContain(privateCheckIn);
    expect(publicDomText).not.toContain(privateBlockReason);
  });

  test("Flow 3 (AC-P0-5.1..5.6, AC-P0-3.2): keeps price snapshots, confirms winning booking & auto-declines overlap, unlocks address, allows adjacent stay, and expires stale pending via Mailpit", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const nextMonth = getUtcMonthOffset(FUTURE_MONTH_OFFSET);
    const checkIn = `${nextMonth}-10`;
    const checkOut = `${nextMonth}-12`;

    const hostEmail = uniqueEmail(`e2e-p0-f3-host-${tag}`);
    const guestAEmail = uniqueEmail(`e2e-p0-f3-guesta-${tag}`);
    const guestBEmail = uniqueEmail(`e2e-p0-f3-guestb-${tag}`);
    const guestCEmail = uniqueEmail(`e2e-p0-f3-guestc-${tag}`);
    const guestDEmail = uniqueEmail(`e2e-p0-f3-guestd-${tag}`);

    const listingTitle = `Alder Ridge Suite ${tag}`;
    const secretAddress = `309 Alder Ridge Rd Apt ${tag}`;
    const secretInstructions = `Front porch lockbox ${tag}-8814.`;

    const hostCtx = await createAccountContext(
      playwright.request,
      apiContextsToDispose,
      {
        fullName: "Owen Host",
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      },
    );
    await createAccountContext(playwright.request, apiContextsToDispose, {
      fullName: "Maya Guest",
      email: guestAEmail,
      password: TEST_PASSWORD,
    });
    const guestBCtx = await createAccountContext(
      playwright.request,
      apiContextsToDispose,
      {
        fullName: "Liam Rival",
        email: guestBEmail,
        password: TEST_PASSWORD,
      },
    );
    const guestCCtx = await createAccountContext(
      playwright.request,
      apiContextsToDispose,
      {
        fullName: "Chloe Adjacent",
        email: guestCEmail,
        password: TEST_PASSWORD,
      },
    );
    const guestDCtx = await createAccountContext(
      playwright.request,
      apiContextsToDispose,
      {
        fullName: "Noah Expiring",
        email: guestDEmail,
        password: TEST_PASSWORD,
      },
    );

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Portland",
      neighborhood: "Nob Hill",
      fullAddress: secretAddress,
      checkInInstructions: secretInstructions,
    });

    // Guest A requests [10, 12) directly via the listing detail UI.
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, guestAEmail, TEST_PASSWORD);
    await page.goto(`/listings/${listingId}`);

    const quoteCard = page.getByRole("complementary");
    const quotePromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/v1/listings/${listingId}/quote`) &&
        response.url().includes(`check_out=${checkOut}`) &&
        response.url().includes("guests=2") &&
        response.request().method() === "GET",
    );
    await quoteCard.getByLabel("Check-in").fill(checkIn);
    await quoteCard.getByLabel("Check-out").fill(checkOut);
    await quoteCard.getByLabel("Guests").fill("2");
    expect((await quotePromise).status()).toBe(200);
    await expect(quoteCard.getByText("Available for your dates")).toBeVisible();

    await quoteCard
      .getByLabel("Message for host (optional)")
      .fill("Arriving around 5 PM.");

    const createBookingPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/bookings") &&
        response.request().method() === "POST",
    );
    await quoteCard.getByRole("button", { name: "Request to book" }).click();
    const createBookingRes = await createBookingPromise;
    expect(createBookingRes.status()).toBe(201);
    const createdPayload = (await createBookingRes.json()) as {
      booking: { id: string };
    };
    const bookingAId = createdPayload.booking.id;

    await expect(page).toHaveURL(
      new RegExp(`/trips/${bookingAId}\\?created=1$`),
    );
    await expect(page.getByText("Pending approval")).toBeVisible();
    await expect(page.getByText("$150 × 2 nights")).toBeVisible();
    await expect(page.getByText("$325", { exact: true })).toBeVisible();
    const pendingDomText = await page.locator("body").innerText();
    expect(pendingDomText).not.toContain(secretAddress);
    expect(pendingDomText).not.toContain(secretInstructions);

    // Guest B submits an overlapping pending booking for the same [10, 12) dates.
    await createPendingBooking(guestBCtx, {
      listingId,
      checkIn,
      checkOut,
      guestNote: "Requesting the exact same weekend.",
    });

    // Host raises listing price and tightens policy; existing pending booking snapshot must remain $325 / Flexible.
    const priceRaiseRes = await hostCtx.patch(
      `/api/v1/host/listings/${listingId}`,
      {
        data: {
          nightly_price_cents: RAISED_NIGHTLY_PRICE_CENTS,
          cleaning_fee_cents: RAISED_CLEANING_FEE_CENTS,
          cancellation_policy: "strict",
        },
      },
    );
    expect(priceRaiseRes.status()).toBe(200);

    // Host opens /host/bookings, verifies both pending requests and locked snapshot, and confirms Guest A.
    const hostBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await signInViaUi(hostPage, hostEmail, TEST_PASSWORD);
    await hostPage.goto("/host/bookings");

    const cardA = hostPage.getByRole("article", {
      name: `${listingTitle} — Maya Guest`,
    });
    const cardB = hostPage.getByRole("article", {
      name: `${listingTitle} — Liam Rival`,
    });
    await expect(cardA).toBeVisible();
    await expect(cardB).toBeVisible();
    await expect(cardA).toContainText("$325");
    await expect(cardA.getByText("Overlapping pending dates")).toBeVisible();
    await expect(cardB.getByText("Overlapping pending dates")).toBeVisible();

    const confirmAPromise = hostPage.waitForResponse(
      (response) =>
        response
          .url()
          .includes(`/api/v1/host/bookings/${bookingAId}/confirm`) &&
        response.request().method() === "POST",
    );
    await cardA.getByRole("button", { name: "Confirm booking" }).click();
    expect((await confirmAPromise).status()).toBe(200);

    await expect(cardA.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(cardB.getByText("Declined", { exact: true })).toBeVisible();
    await expect(
      cardB.getByText(
        "Dates are no longer available because another booking was confirmed.",
      ),
    ).toBeVisible();

    // AC-P0-3.2: Host cannot block a date covered by a confirmed booking.
    const blockConflictRes = await hostCtx.post(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        data: {
          start_date: checkIn,
          end_date: checkIn,
          reason: "Should conflict with confirmed stay",
        },
      },
    );
    expect(blockConflictRes.status()).toBe(409);

    // Guest A reloads /trips/[id] and sees Confirmed status, locked snapshot ($325 / Flexible), and unlocked address.
    await page.goto(`/trips/${bookingAId}`);
    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(page.getByText("$150 × 2 nights")).toBeVisible();
    await expect(page.getByText("$325", { exact: true })).toBeVisible();
    await expect(page.getByText("Flexible", { exact: true })).toBeVisible();
    await expect(page.getByText(secretAddress)).toBeVisible();
    await expect(page.getByText(secretInstructions)).toBeVisible();

    // AC-P0-5.3: Adjacent back-to-back stay [12, 14) succeeds under half-open [check_in, check_out).
    const bookingCId = await createPendingBooking(guestCCtx, {
      listingId,
      checkIn: `${nextMonth}-12`,
      checkOut: `${nextMonth}-14`,
    });
    const confirmCRes = await hostCtx.post(
      `/api/v1/host/bookings/${bookingCId}/confirm`,
    );
    expect(confirmCRes.status()).toBe(200);

    // AC-P0-5.6: Stale pending booking expires via scoped run-maintenance and rejects late confirm with 409.
    const bookingDId = await createPendingBooking(guestDCtx, {
      listingId,
      checkIn: `${nextMonth}-20`,
      checkOut: `${nextMonth}-22`,
    });
    const futureNow = new Date(Date.now() + EXPIRY_ADVANCE_MS).toISOString();
    const maintRes = await request.post(
      `${E2E_API_BASE_URL}/api/v1/internal/run-maintenance`,
      {
        data: { now: futureNow, listing_id: listingId },
      },
    );
    expect(maintRes.status()).toBe(200);
    const maintBody = (await maintRes.json()) as {
      expired_count: number;
      completed_count: number;
    };
    expect(maintBody.expired_count).toBeGreaterThanOrEqual(1);
    expect(maintBody.completed_count).toBe(0);

    const lateConfirmDRes = await hostCtx.post(
      `/api/v1/host/bookings/${bookingDId}/confirm`,
    );
    expect(lateConfirmDRes.status()).toBe(409);

    // Verify Mailpit delivered emails for Host booking request, confirmed Guest A, auto-declined Guest B, and expired Guest D.
    await waitForMailpitMessageMatching(request, hostEmail, listingTitle);

    const guestAEmailMsg = await waitForMailpitMessageMatching(
      request,
      guestAEmail,
      secretAddress,
    );
    expect(guestAEmailMsg.Text).toContain(secretInstructions);

    await waitForMailpitMessageMatching(
      request,
      guestBEmail,
      "Dates are no longer available because another booking was confirmed.",
    );
    await waitForMailpitMessageMatching(request, guestDEmail, "expired");
  });
});
