import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequest,
  type APIRequestContext,
  type Locator,
} from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";
const LISTING_PHOTO_URL_RE = new RegExp(
  `^${E2E_API_BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/uploads/listings/`,
);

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

function getUtcMonthOffset(deltaMonths: number): string {
  const now = new Date();
  const totalMonths =
    now.getUTCFullYear() * 12 + now.getUTCMonth() + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = totalMonths - year * 12 + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

interface SeedListingParams {
  title: string;
  description: string;
  property_type: "apartment" | "house" | "villa" | "studio" | "private_room";
  city: string;
  neighborhood: string;
  full_address: string;
  check_in_instructions: string;
  house_rules: string;
  max_guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  amenities: string[];
  nightly_price_cents: number;
  cleaning_fee_cents: number;
  min_nights: number;
  cancellation_policy: "flexible" | "moderate" | "strict";
  photos?: Buffer[];
  status: "draft" | "published" | "unlisted";
  blockedRange?: {
    start_date: string;
    end_date: string;
    reason: string;
  };
}

async function createHostContext(
  apiRequest: APIRequest,
  params: { fullName: string; email: string; password: string },
): Promise<APIRequestContext> {
  const ctx = await apiRequest.newContext({
    baseURL: E2E_API_BASE_URL,
  });

  const registerRes = await ctx.post("/api/v1/auth/register", {
    data: {
      full_name: params.fullName,
      email: params.email,
      password: params.password,
    },
  });
  expect(registerRes.status()).toBe(201);

  const modeRes = await ctx.patch("/api/v1/profile/mode", {
    data: { active_mode: "host" },
  });
  expect(modeRes.status()).toBe(200);

  return ctx;
}

async function seedListingViaHostApi(
  hostCtx: APIRequestContext,
  params: SeedListingParams,
): Promise<string> {
  const createRes = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description: params.description,
      property_type: params.property_type,
      city: params.city,
      neighborhood: params.neighborhood,
      full_address: params.full_address,
      check_in_instructions: params.check_in_instructions,
      house_rules: params.house_rules,
      max_guests: params.max_guests,
      bedrooms: params.bedrooms,
      beds: params.beds,
      bathrooms: params.bathrooms,
      amenities: params.amenities,
      nightly_price_cents: params.nightly_price_cents,
      cleaning_fee_cents: params.cleaning_fee_cents,
      min_nights: params.min_nights,
      cancellation_policy: params.cancellation_policy,
    },
  });
  expect(createRes.status()).toBe(201);
  const created = (await createRes.json()) as { listing: { id: string } };
  const listingId = created.listing.id;

  const photos = params.photos ?? [];
  for (let i = 0; i < photos.length; i += 1) {
    const uploadRes = await hostCtx.post(
      `/api/v1/host/listings/${listingId}/photos`,
      {
        multipart: {
          photo: {
            name: `photo-${i + 1}.png`,
            mimeType: "image/png",
            buffer: photos[i] ?? VALID_PNG_A,
          },
        },
      },
    );
    expect(uploadRes.status()).toBe(201);
  }

  if (params.status === "published" || params.status === "unlisted") {
    const publishRes = await hostCtx.patch(
      `/api/v1/host/listings/${listingId}/status`,
      {
        data: { status: "published" },
      },
    );
    expect(publishRes.status()).toBe(200);
  }

  if (params.status === "unlisted") {
    const unlistRes = await hostCtx.patch(
      `/api/v1/host/listings/${listingId}/status`,
      {
        data: { status: "unlisted" },
      },
    );
    expect(unlistRes.status()).toBe(200);
  }

  if (params.blockedRange) {
    const blockRes = await hostCtx.post(
      `/api/v1/host/listings/${listingId}/calendar/blocked-dates`,
      {
        data: params.blockedRange,
      },
    );
    expect(blockRes.status()).toBe(200);
  }

  return listingId;
}

async function expectLoadedListingPhoto(imageLocator: Locator): Promise<void> {
  await expect(imageLocator).toBeVisible();
  await expect(imageLocator).toHaveAttribute("src", LISTING_PHOTO_URL_RE);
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
}

test.describe("Guest explore search, filters, and listing detail workspace", () => {
  const apiContextsToDispose: APIRequestContext[] = [];

  test.afterEach(async () => {
    while (apiContextsToDispose.length > 0) {
      const ctx = apiContextsToDispose.pop();
      await ctx?.dispose();
    }
  });

  test("AC-P0-4.1, AC-P0-4.2 & AC-P0-4.3: searches, filters, sorts published stays and validates detail privacy, calendar, and quote breakdown", async ({
    page,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 6);
    const city = `Portola-${tag}`;
    const hostEmail = uniqueEmail(`e2e-explore-host-${tag}`);
    const nextMonth = getUtcMonthOffset(1);
    const privateAddress = `901 Secret Pier Rd, Unit ${tag}`;
    const privateCheckIn = `Vault code 7742-${tag} behind cedar bench.`;
    const privateBlockReason = `Owner plumbing secret ${tag}`;

    const hostCtx = await createHostContext(playwright.request, {
      fullName: "Elena Harbor",
      email: hostEmail,
      password: "Password123!",
    });
    apiContextsToDispose.push(hostCtx);

    const loftTitle = `Harbor Loft ${tag}`;
    const villaTitle = `Hillcrest Villa ${tag}`;
    const studioTitle = `Cozy Studio ${tag}`;
    const draftTitle = `Hidden Draft ${tag}`;
    const unlistedTitle = `Hidden Unlisted ${tag}`;

    const loftId = await seedListingViaHostApi(hostCtx, {
      title: loftTitle,
      description: "Sunlit loft overlooking the marina with dedicated desk.",
      property_type: "apartment",
      city,
      neighborhood: "Harbor View",
      full_address: privateAddress,
      check_in_instructions: privateCheckIn,
      house_rules: "Quiet hours after 10 PM.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1.5,
      amenities: ["wifi", "kitchen", "workspace"],
      nightly_price_cents: 12000,
      cleaning_fee_cents: 3500,
      min_nights: 2,
      cancellation_policy: "moderate",
      photos: [VALID_PNG_A, VALID_PNG_B],
      status: "published",
      blockedRange: {
        start_date: `${nextMonth}-15`,
        end_date: `${nextMonth}-16`,
        reason: privateBlockReason,
      },
    });

    await seedListingViaHostApi(hostCtx, {
      title: villaTitle,
      description: "Spacious hillside villa with private pool.",
      property_type: "villa",
      city,
      neighborhood: "Hillcrest",
      full_address: "200 Villa Crest Ln",
      check_in_instructions: "Gate code 5511.",
      house_rules: "No parties.",
      max_guests: 6,
      bedrooms: 3,
      beds: 4,
      bathrooms: 2.5,
      amenities: ["wifi", "kitchen", "pool"],
      nightly_price_cents: 26000,
      cleaning_fee_cents: 5000,
      min_nights: 4,
      cancellation_policy: "strict",
      photos: [VALID_PNG_B],
      status: "published",
    });

    await seedListingViaHostApi(hostCtx, {
      title: studioTitle,
      description: "Compact downtown studio steps from cafes.",
      property_type: "studio",
      city,
      neighborhood: "Old Town",
      full_address: "14 Market Alley",
      check_in_instructions: "Key in front lockbox.",
      house_rules: "No smoking.",
      max_guests: 2,
      bedrooms: 0,
      beds: 1,
      bathrooms: 1,
      amenities: ["wifi"],
      nightly_price_cents: 8500,
      cleaning_fee_cents: 1500,
      min_nights: 1,
      cancellation_policy: "flexible",
      photos: [VALID_PNG_A],
      status: "published",
    });

    await seedListingViaHostApi(hostCtx, {
      title: draftTitle,
      description: "Draft stay that must never appear publicly.",
      property_type: "apartment",
      city,
      neighborhood: "Draft Row",
      full_address: "1 Draft Way",
      check_in_instructions: "Not published.",
      house_rules: "None.",
      max_guests: 2,
      bedrooms: 1,
      beds: 1,
      bathrooms: 1,
      amenities: ["wifi"],
      nightly_price_cents: 9000,
      cleaning_fee_cents: 1000,
      min_nights: 1,
      cancellation_policy: "flexible",
      status: "draft",
    });

    await seedListingViaHostApi(hostCtx, {
      title: unlistedTitle,
      description: "Unlisted stay that must never appear publicly.",
      property_type: "house",
      city,
      neighborhood: "Quiet Cove",
      full_address: "2 Unlisted Way",
      check_in_instructions: "Not published.",
      house_rules: "None.",
      max_guests: 4,
      bedrooms: 2,
      beds: 2,
      bathrooms: 1,
      amenities: ["wifi"],
      nightly_price_cents: 11000,
      cleaning_fee_cents: 2000,
      min_nights: 1,
      cancellation_policy: "flexible",
      photos: [VALID_PNG_A],
      status: "unlisted",
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");

    const exploreRegion = page.getByRole("region", { name: "Explore stays" });
    await expect(exploreRegion).toBeVisible();

    // Filter by unique city to isolate our seeded stays; draft and unlisted must never appear.
    await exploreRegion.getByLabel("Location or keyword").fill(city);
    const citySearchPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.url().includes(`q=${encodeURIComponent(city)}`) &&
        res.request().method() === "GET",
    );
    await exploreRegion.getByRole("button", { name: "Search" }).click();
    expect((await citySearchPromise).status()).toBe(200);

    await expect(exploreRegion.getByRole("article", { name: loftTitle })).toBeVisible();
    await expect(exploreRegion.getByRole("article", { name: villaTitle })).toBeVisible();
    await expect(exploreRegion.getByRole("article", { name: studioTitle })).toBeVisible();
    await expect(exploreRegion.getByText(draftTitle)).toBeHidden();
    await expect(exploreRegion.getByText(unlistedTitle)).toBeHidden();

    // Sort by price ascending then descending.
    const priceAscPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.url().includes("sort=price_asc"),
    );
    await exploreRegion.getByLabel("Sort by").selectOption("price_asc");
    expect((await priceAscPromise).status()).toBe(200);

    const ascTitles = await exploreRegion.locator("article h3").allTextContents();
    expect(ascTitles).toEqual([studioTitle, loftTitle, villaTitle]);

    const priceDescPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.url().includes("sort=price_desc"),
    );
    await exploreRegion.getByLabel("Sort by").selectOption("price_desc");
    expect((await priceDescPromise).status()).toBe(200);

    const descTitles = await exploreRegion.locator("article h3").allTextContents();
    expect(descTitles).toEqual([villaTitle, loftTitle, studioTitle]);

    // Dates overlapping Loft's blocked dates [15, 17) (2 nights): Loft blocked, Villa min_nights=4 > 2, only Studio remains.
    await exploreRegion
      .getByLabel("Check-in", { exact: true })
      .fill(`${nextMonth}-15`);
    await exploreRegion
      .getByLabel("Check-out", { exact: true })
      .fill(`${nextMonth}-17`);
    const blockedSearchPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.url().includes(`check_in=${nextMonth}-15`),
    );
    await exploreRegion.getByRole("button", { name: "Search" }).click();
    expect((await blockedSearchPromise).status()).toBe(200);

    await expect(exploreRegion.getByRole("article", { name: studioTitle })).toBeVisible();
    await expect(exploreRegion.getByRole("article", { name: loftTitle })).toBeHidden();
    await expect(exploreRegion.getByRole("article", { name: villaTitle })).toBeHidden();

    // Half-open boundary [13, 15) checks out on blocked day 15: Loft must be available.
    await exploreRegion
      .getByLabel("Check-in", { exact: true })
      .fill(`${nextMonth}-13`);
    await exploreRegion
      .getByLabel("Check-out", { exact: true })
      .fill(`${nextMonth}-15`);
    const halfOpenPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.url().includes(`check_in=${nextMonth}-13`) &&
        res.url().includes(`check_out=${nextMonth}-15`),
    );
    await exploreRegion.getByRole("button", { name: "Search" }).click();
    expect((await halfOpenPromise).status()).toBe(200);
    await expect(exploreRegion.getByRole("article", { name: loftTitle })).toBeVisible();

    // Combined filter: guests, min/max price, property type, amenities, and open dates [10, 13).
    await exploreRegion
      .getByLabel("Check-in", { exact: true })
      .fill(`${nextMonth}-10`);
    await exploreRegion
      .getByLabel("Check-out", { exact: true })
      .fill(`${nextMonth}-13`);
    await exploreRegion.getByLabel("Guests").fill("3");
    await exploreRegion.getByLabel("Min price ($)").fill("100");
    await exploreRegion.getByLabel("Max price ($)").fill("200");
    await exploreRegion.getByLabel("Property type").selectOption("apartment");
    await exploreRegion.getByLabel("Wi-Fi").check();
    await exploreRegion.getByLabel("Workspace").check();

    const combinedSearchPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.url().includes("property_type=apartment") &&
        res.url().includes("amenities=wifi%2Cworkspace"),
    );
    await exploreRegion.getByRole("button", { name: "Search" }).click();
    expect((await combinedSearchPromise).status()).toBe(200);

    await expect(exploreRegion.getByRole("article", { name: loftTitle })).toBeVisible();
    await expect(exploreRegion.getByRole("article", { name: villaTitle })).toBeHidden();
    await expect(exploreRegion.getByRole("article", { name: studioTitle })).toBeHidden();

    // Open listing detail carrying check_in, check_out, and guests forward.
    await exploreRegion
      .getByRole("article", { name: loftTitle })
      .getByRole("link", { name: "View details" })
      .click();

    await expect(page).toHaveURL(
      new RegExp(
        `/listings/${loftId}\\?check_in=${nextMonth}-10&check_out=${nextMonth}-13&guests=3`,
      ),
    );

    await expect(page.getByRole("heading", { level: 1, name: loftTitle })).toBeVisible();
    await expect(page.getByText(`Harbor View, ${city}`)).toBeVisible();
    await expect(
      page.getByText(
        "Exact street address and check-in instructions are shared after a booking is confirmed.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Hosted by Elena Harbor")).toBeVisible();

    // Photo gallery loads real image and switches between photos ordered by sort_order.
    const galleryRegion = page.getByRole("region", {
      name: "Listing photo gallery",
    });
    const heroImage = galleryRegion.locator("img").first();
    await expectLoadedListingPhoto(heroImage);
    await expect(galleryRegion.getByText("1 / 2")).toBeVisible();

    const secondThumb = galleryRegion.getByRole("button", {
      name: "View photo 2 of 2",
    });
    await expect(secondThumb).toHaveAttribute("aria-pressed", "false");
    await secondThumb.click();
    await expect(secondThumb).toHaveAttribute("aria-pressed", "true");
    await expect(galleryRegion.getByText("2 / 2")).toBeVisible();

    // AC-P0-4.3 & privacy: neither DOM nor public API JSON may expose private fields.
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain(privateAddress);
    expect(bodyText).not.toContain(privateCheckIn);
    expect(bodyText).not.toContain(hostEmail);
    expect(bodyText).not.toContain(privateBlockReason);

    const publicDetailApiRes = await page.request.get(
      `${E2E_API_BASE_URL}/api/v1/listings/${loftId}?month=${nextMonth}`,
    );
    expect(publicDetailApiRes.status()).toBe(200);
    const publicDetailText = await publicDetailApiRes.text();
    expect(publicDetailText).not.toContain("full_address");
    expect(publicDetailText).not.toContain("check_in_instructions");
    expect(publicDetailText).not.toContain(privateAddress);
    expect(publicDetailText).not.toContain(privateCheckIn);
    expect(publicDetailText).not.toContain(hostEmail);
    expect(publicDetailText).not.toContain(privateBlockReason);

    // Monthly calendar reflects unavailable blocked dates vs open dates and navigates months.
    const calendarGrid = page.getByRole("grid");
    await expect(
      calendarGrid.locator(`[data-date="${nextMonth}-15"]`),
    ).toHaveAttribute("data-availability", "unavailable");
    await expect(
      calendarGrid.locator(`[data-date="${nextMonth}-16"]`),
    ).toHaveAttribute("data-availability", "unavailable");
    await expect(
      calendarGrid.locator(`[data-date="${nextMonth}-10"]`),
    ).toHaveAttribute("data-availability", "available");

    const monthAfterNext = getUtcMonthOffset(2);
    const nextMonthPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${loftId}`) &&
        res.url().includes(`month=${monthAfterNext}`),
    );
    await page.getByRole("button", { name: "Next month" }).click();
    expect((await nextMonthPromise).status()).toBe(200);
    await expect(
      calendarGrid.locator(`[data-date="${monthAfterNext}-01"]`),
    ).toHaveAttribute("data-availability", "available");

    const prevMonthPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${loftId}`) &&
        res.url().includes(`month=${nextMonth}`),
    );
    await page.getByRole("button", { name: "Previous month" }).click();
    expect((await prevMonthPromise).status()).toBe(200);
    await expect(
      calendarGrid.locator(`[data-date="${nextMonth}-15"]`),
    ).toHaveAttribute("data-availability", "unavailable");

    // Initial SSR quote breakdown for 3 nights ($120 * 3 + $35 = $395).
    const quoteCard = page.getByRole("complementary");
    await expect(quoteCard.getByText("Available for your dates")).toBeVisible();
    await expect(quoteCard.getByText("$120 × 3 nights")).toBeVisible();
    await expect(quoteCard.getByText("$360", { exact: true })).toBeVisible();
    await expect(quoteCard.getByText("$35", { exact: true })).toBeVisible();
    await expect(quoteCard.getByText("$395", { exact: true })).toBeVisible();

    // Overlapping blocked night -> DATES_UNAVAILABLE reason.
    const blockedQuotePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${loftId}/quote`) &&
        res.url().includes(`check_in=${nextMonth}-14`) &&
        res.url().includes(`check_out=${nextMonth}-16`),
    );
    await quoteCard.getByLabel("Check-in").fill(`${nextMonth}-14`);
    await quoteCard.getByLabel("Check-out").fill(`${nextMonth}-16`);
    expect((await blockedQuotePromise).status()).toBe(200);
    await expect(quoteCard.getByRole("alert")).toContainText(
      "Not available for your selection",
    );
    await expect(quoteCard.getByRole("alert")).toContainText(
      "Unavailable dates:",
    );

    // Fewer nights than min_nights (1 night < 2) -> BELOW_MIN_NIGHTS reason.
    const minNightsPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${loftId}/quote`) &&
        res.url().includes(`check_in=${nextMonth}-10`) &&
        res.url().includes(`check_out=${nextMonth}-11`),
    );
    await quoteCard.getByLabel("Check-in").fill(`${nextMonth}-10`);
    await quoteCard.getByLabel("Check-out").fill(`${nextMonth}-11`);
    expect((await minNightsPromise).status()).toBe(200);
    await expect(quoteCard.getByRole("alert")).toContainText("2 nights");

    // Exceeds max_guests (6 > 4) -> EXCEEDS_MAX_GUESTS reason.
    const maxGuestsPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${loftId}/quote`) &&
        res.url().includes("guests=6"),
    );
    await quoteCard.getByLabel("Check-out").fill(`${nextMonth}-13`);
    await quoteCard.getByLabel("Guests").fill("6");
    expect((await maxGuestsPromise).status()).toBe(200);
    await expect(quoteCard.getByRole("alert")).toContainText("4 guests");

    const overflowPx = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflowPx).toBeLessThanOrEqual(0);
  });

  test("mobile 375px explore and detail pages keep zero overflow, >= 40px targets, and recover from network errors via Retry", async ({
    page,
    playwright,
  }) => {
    const tag = randomUUID().slice(0, 6);
    const city = `MobileBay-${tag}`;
    const nextMonth = getUtcMonthOffset(1);

    const hostCtx = await createHostContext(playwright.request, {
      fullName: "Samira Coast",
      email: uniqueEmail(`e2e-mobile-host-${tag}`),
      password: "Password123!",
    });
    apiContextsToDispose.push(hostCtx);

    const stayTitle = `Seaside Retreat ${tag}`;
    const listingId = await seedListingViaHostApi(hostCtx, {
      title: stayTitle,
      description: "Bright coastal apartment for mobile layout and retry tests.",
      property_type: "apartment",
      city,
      neighborhood: "Pier District",
      full_address: "500 Private Pier Ave",
      check_in_instructions: "Front keypad 9912.",
      house_rules: "No pets.",
      max_guests: 3,
      bedrooms: 1,
      beds: 2,
      bathrooms: 1,
      amenities: ["wifi", "kitchen"],
      nightly_price_cents: 15000,
      cleaning_fee_cents: 2500,
      min_nights: 1,
      cancellation_policy: "flexible",
      photos: [VALID_PNG_A, VALID_PNG_B],
      status: "published",
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/?q=${encodeURIComponent(city)}`);

    const exploreRegion = page.getByRole("region", { name: "Explore stays" });
    await expect(exploreRegion.getByRole("article", { name: stayTitle })).toBeVisible();

    const searchButton = exploreRegion.getByRole("button", { name: "Search" });
    const searchBox = await searchButton.boundingBox();
    expect(searchBox).not.toBeNull();
    expect(searchBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const exploreOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(exploreOverflow).toBeLessThanOrEqual(0);

    // Simulate network failure on Explore search and recover with Retry.
    await page.route("**/api/v1/listings*", async (route) => {
      await route.abort("failed");
    });

    await searchButton.click();
    const exploreAlert = exploreRegion.getByRole("alert");
    await expect(exploreAlert).toBeVisible();
    await expect(exploreAlert).toContainText("Unable to load published stays");

    const exploreRetry = exploreAlert.getByRole("button", { name: "Retry" });
    const retryBox = await exploreRetry.boundingBox();
    expect(retryBox).not.toBeNull();
    expect(retryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.unroute("**/api/v1/listings*");
    const retrySearchPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/listings") &&
        res.request().method() === "GET",
    );
    await exploreRetry.click();
    expect((await retrySearchPromise).status()).toBe(200);
    await expect(exploreAlert).toBeHidden();
    await expect(exploreRegion.getByRole("article", { name: stayTitle })).toBeVisible();

    // Navigate to detail page on mobile 375px and verify layout + quote Retry.
    await page.goto(`/listings/${listingId}`);
    await expect(page.getByRole("heading", { level: 1, name: stayTitle })).toBeVisible();

    const quoteCard = page.getByRole("complementary");
    const calcButton = quoteCard.getByRole("button", {
      name: "Calculate price",
    });
    const calcBox = await calcButton.boundingBox();
    expect(calcBox).not.toBeNull();
    expect(calcBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    const detailOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(detailOverflow).toBeLessThanOrEqual(0);

    await page.route(`**/api/v1/listings/${listingId}/quote*`, async (route) => {
      await route.abort("failed");
    });

    await quoteCard.getByLabel("Check-in").fill(`${nextMonth}-05`);
    await quoteCard.getByLabel("Check-out").fill(`${nextMonth}-07`);

    const quoteAlert = quoteCard.getByRole("alert");
    await expect(quoteAlert).toBeVisible();
    await expect(quoteAlert).toContainText("Unable to calculate stay price");

    const quoteRetry = quoteAlert.getByRole("button", { name: "Retry" });
    const quoteRetryBox = await quoteRetry.boundingBox();
    expect(quoteRetryBox).not.toBeNull();
    expect(quoteRetryBox?.height ?? 0).toBeGreaterThanOrEqual(40);

    await page.unroute(`**/api/v1/listings/${listingId}/quote*`);
    const quoteRetryPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/listings/${listingId}/quote`) &&
        res.request().method() === "GET",
    );
    await quoteRetry.click();
    expect((await quoteRetryPromise).status()).toBe(200);
    await expect(quoteCard.getByText("Available for your dates")).toBeVisible();
    await expect(quoteCard.getByText("$325", { exact: true })).toBeVisible();

    // Missing stay shows friendly 404 screen with Back to Explore link.
    await page.goto("/listings/00000000-0000-0000-0000-000000000000");
    await expect(
      page.getByRole("heading", { level: 1, name: "Stay not found" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to Explore" }),
    ).toBeVisible();
  });
});
