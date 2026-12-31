import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequest,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from "@playwright/test";

const E2E_API_BASE_URL = "http://127.0.0.1:23319";
const MAILPIT_API_BASE_URL = "http://127.0.0.1:18414";
const DESKTOP_VIEWPORT = { width: 1280, height: 900 } as const;
const MOBILE_VIEWPORT = { width: 375, height: 812 } as const;
const MIN_TOUCH_TARGET_PX = 40;
const MAILPIT_POLL_TIMEOUT_MS = 5_000;
const MAILPIT_LIST_LIMIT = 500;
const BOOKING_MONTH_OFFSET = 5;
const TAG_UUID_LENGTH = 8;
const TEST_PASSWORD = "Password123!";

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);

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

  const registerResponse = await ctx.post("/api/v1/auth/register", {
    data: {
      full_name: params.fullName,
      email: params.email,
      password: params.password,
    },
  });
  expect(registerResponse.status()).toBe(201);

  if (params.switchToHost) {
    const modeResponse = await ctx.patch("/api/v1/profile/mode", {
      data: { active_mode: "host" },
    });
    expect(modeResponse.status()).toBe(200);
  }

  return ctx;
}

async function seedPublishedListing(
  hostCtx: APIRequestContext,
  params: {
    title: string;
    city: string;
    neighborhood: string;
    fullAddress: string;
    checkInInstructions: string;
    nightlyPriceCents?: number;
  },
): Promise<string> {
  const createResponse = await hostCtx.post("/api/v1/host/listings", {
    data: {
      title: params.title,
      description:
        "Quiet sunlit apartment with fast Wi-Fi, equipped kitchen, and self check-in.",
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
      nightly_price_cents: params.nightlyPriceCents ?? 16500,
      cleaning_fee_cents: 2500,
      min_nights: 2,
      cancellation_policy: "moderate",
    },
  });
  expect(createResponse.status()).toBe(201);
  const created = (await createResponse.json()) as { listing: { id: string } };
  const listingId = created.listing.id;

  const uploadResponse = await hostCtx.post(
    `/api/v1/host/listings/${listingId}/photos`,
    {
      multipart: {
        photo: {
          name: "cover.png",
          mimeType: "image/png",
          buffer: VALID_PNG,
        },
        caption: "Bright living room",
      },
    },
  );
  expect(uploadResponse.status()).toBe(201);

  const publishResponse = await hostCtx.patch(
    `/api/v1/host/listings/${listingId}/status`,
    {
      data: { status: "published" },
    },
  );
  expect(publishResponse.status()).toBe(200);

  return listingId;
}

async function createCompletedBookingViaApi(
  request: APIRequestContext,
  hostCtx: APIRequestContext,
  guestCtx: APIRequestContext,
  params: {
    listingId: string;
    checkIn: string;
    checkOut: string;
    afterCheckOutIso: string;
  },
): Promise<string> {
  const bookingResponse = await guestCtx.post("/api/v1/bookings", {
    data: {
      listing_id: params.listingId,
      check_in: params.checkIn,
      check_out: params.checkOut,
      guests_count: 2,
      guest_note: "Looking forward to our stay.",
    },
  });
  expect(bookingResponse.status()).toBe(201);
  const bookingBody = (await bookingResponse.json()) as {
    booking: { id: string };
  };
  const bookingId = bookingBody.booking.id;

  const confirmResponse = await hostCtx.post(
    `/api/v1/host/bookings/${bookingId}/confirm`,
  );
  expect(confirmResponse.status()).toBe(200);

  // Scope maintenance to this listing_id so concurrent E2E specs are unaffected.
  const maintenanceResponse = await request.post(
    `${E2E_API_BASE_URL}/api/v1/internal/run-maintenance`,
    {
      data: {
        now: params.afterCheckOutIso,
        listing_id: params.listingId,
      },
    },
  );
  expect(maintenanceResponse.status()).toBe(200);
  const maintenanceBody = (await maintenanceResponse.json()) as {
    completed_count: number;
  };
  expect(maintenanceBody.completed_count).toBeGreaterThanOrEqual(1);

  return bookingId;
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

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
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
        // Use a high limit so concurrent E2E specs do not push this email off Mailpit's first page.
        const listResponse = await request.get(
          `${MAILPIT_API_BASE_URL}/api/v1/messages?limit=${MAILPIT_LIST_LIMIT}`,
        );
        if (!listResponse.ok()) {
          return false;
        }
        const payload = (await listResponse.json()) as MailpitMessagesResponse;
        const matched = (payload.messages ?? []).filter((message) =>
          (message.To ?? []).some(
            (recipient) => recipient.Address.toLowerCase() === targetEmail,
          ),
        );

        for (const summary of matched) {
          const detailResponse = await request.get(
            `${MAILPIT_API_BASE_URL}/api/v1/message/${summary.ID}`,
          );
          if (!detailResponse.ok()) {
            continue;
          }
          const detail = (await detailResponse.json()) as MailpitMessageDetail;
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

test.describe("Favorites (Wishlist), Post-Stay Reviews, Host Replies, Mailpit new_review, Guards, and Mobile 375px", () => {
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

  test("AC-P0-8.1: Guest saves on Explore, persists across SSR reload, syncs with Listing Detail and /wishlist, stays idempotent, and unsaves cleanly", async ({
    page,
    playwright,
  }) => {
    const tag = uniqueTag();
    const hostEmail = uniqueEmail(`e2e-p12-s1-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p12-s1-guest-${tag}`);
    const listingTitle = `Cedar Ridge Studio ${tag}`;

    const [hostCtx, guestCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Elena Host ${tag}`,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Lucas Guest ${tag}`,
        email: guestEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Portland",
      neighborhood: "Pearl District",
      fullAddress: `418 NW 11th Ave ${tag}`,
      checkInInstructions: `Door code ${tag}-3012`,
    });

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, guestEmail, TEST_PASSWORD);

    // Filter Explore by unique tag so this listing is isolated from parallel specs.
    await page.goto(`/?q=${encodeURIComponent(tag)}`);
    const exploreCard = page.getByRole("article", { name: listingTitle });
    await expect(exploreCard).toBeVisible();

    const exploreSaveButton = exploreCard.getByRole("button", {
      name: "Save to wishlist",
    });
    await expect(exploreSaveButton).toHaveAttribute("aria-pressed", "false");

    const addFavPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/favorites/${listingId}`) &&
        response.request().method() === "PUT",
    );
    await exploreSaveButton.click();
    expect((await addFavPromise).status()).toBe(200);

    const exploreSavedButton = exploreCard.getByRole("button", {
      name: "Remove from wishlist",
    });
    await expect(exploreSavedButton).toHaveAttribute("aria-pressed", "true");

    // Reloading confirms SSR forwarded the session cookie and preserved is_favorited=true.
    await page.reload();
    await expect(
      page
        .getByRole("article", { name: listingTitle })
        .getByRole("button", { name: "Remove from wishlist" }),
    ).toHaveAttribute("aria-pressed", "true");

    // Listing Detail pill button reflects Saved state.
    await page.goto(`/listings/${listingId}`);
    const detailSavedButton = page.getByRole("button", {
      name: "Remove from wishlist",
    });
    await expect(detailSavedButton).toHaveAttribute("aria-pressed", "true");
    await expect(detailSavedButton).toContainText("Saved");

    // Navigate to /wishlist via primary header link and verify saved stay is rendered.
    const primaryNav = page.getByRole("navigation", {
      name: "Primary navigation",
    });
    await primaryNav.getByRole("link", { name: "Wishlist", exact: true }).click();
    await expect(page).toHaveURL(/\/wishlist$/);

    const wishlistSection = page.getByRole("region", { name: "Saved stays" });
    await expect(wishlistSection.getByText("1 saved stay")).toBeVisible();
    const wishlistCard = wishlistSection.getByRole("article", {
      name: listingTitle,
    });
    await expect(wishlistCard).toBeVisible();

    // Repeated PUT /api/v1/favorites/:id is idempotent and never duplicates the wishlist card.
    const duplicatePutResponse = await guestCtx.put(
      `/api/v1/favorites/${listingId}`,
    );
    expect(duplicatePutResponse.status()).toBe(200);

    await page.reload();
    await expect(wishlistSection.getByText("1 saved stay")).toBeVisible();
    await expect(
      wishlistSection.getByRole("article", { name: listingTitle }),
    ).toHaveCount(1);

    // Unsave directly on /wishlist and verify empty state + Explore reset.
    const removeFavPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/favorites/${listingId}`) &&
        response.request().method() === "DELETE",
    );
    await wishlistSection
      .getByRole("article", { name: listingTitle })
      .getByRole("button", { name: "Remove from wishlist" })
      .click();
    expect((await removeFavPromise).status()).toBe(200);

    await expect(
      wishlistSection.getByRole("heading", { name: "No saved stays yet" }),
    ).toBeVisible();
    await expect(wishlistSection.getByText("0 saved stays")).toBeVisible();

    await page.goto(`/?q=${encodeURIComponent(tag)}`);
    await expect(
      page
        .getByRole("article", { name: listingTitle })
        .getByRole("button", { name: "Save to wishlist" }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  test("AC-P0-8.2 & AC-P0-8.3: Guest reviews completed trip with inline validation, blocks duplicate 409, updates rating summary and rating_desc sort", async ({
    page,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostEmail = uniqueEmail(`e2e-p12-s2-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p12-s2-guest-${tag}`);
    const guestName = `Maya Guest ${tag}`;
    const highRatedTitle = `Alpine Vista Loft ${tag}`;
    const lowRatedTitle = `Timber Creek Cabin ${tag}`;
    const reviewComment = `Spotless apartment, smooth self check-in, and peaceful views throughout stay ${tag}.`;

    const [hostCtx, guestCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: `Owen Host ${tag}`,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: guestName,
        email: guestEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const [highListingId, lowListingId] = await Promise.all([
      seedPublishedListing(hostCtx, {
        title: highRatedTitle,
        city: "Denver",
        neighborhood: "LoDo",
        fullAddress: `1520 Blake St ${tag}`,
        checkInInstructions: `Keypad ${tag}-8811`,
      }),
      seedPublishedListing(hostCtx, {
        title: lowRatedTitle,
        city: "Denver",
        neighborhood: "RiNo",
        fullAddress: `2810 Larimer St ${tag}`,
        checkInInstructions: `Keypad ${tag}-8822`,
      }),
    ]);

    const [highBookingId, lowBookingId] = await Promise.all([
      createCompletedBookingViaApi(request, hostCtx, guestCtx, {
        listingId: highListingId,
        checkIn: `${stayMonth}-05`,
        checkOut: `${stayMonth}-07`,
        afterCheckOutIso: `${stayMonth}-08T00:00:00.000Z`,
      }),
      createCompletedBookingViaApi(request, hostCtx, guestCtx, {
        listingId: lowListingId,
        checkIn: `${stayMonth}-10`,
        checkOut: `${stayMonth}-12`,
        afterCheckOutIso: `${stayMonth}-13T00:00:00.000Z`,
      }),
    ]);

    // Seed a 3-star review on the second listing so Top rated (rating_desc) ordering is verifiable.
    const lowReviewResponse = await guestCtx.post(
      `/api/v1/bookings/${lowBookingId}/review`,
      {
        data: {
          rating: 3,
          comment: `Comfortable enough stay with minor street noise during ${tag}.`,
        },
      },
    );
    expect(lowReviewResponse.status()).toBe(201);

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await signInViaUi(page, guestEmail, TEST_PASSWORD);
    await page.goto(`/trips/${highBookingId}`);

    const reviewSection = page.getByRole("region", {
      name: "Review your stay",
    });
    await expect(reviewSection).toBeVisible();

    // Short comment (< 10 chars) triggers inline validation without submitting.
    await reviewSection
      .getByRole("radiogroup", { name: "Star rating" })
      .getByRole("radio", { name: "5 stars" })
      .click();
    await reviewSection.getByLabel("Public review").fill("Too short");
    await reviewSection.getByRole("button", { name: "Submit review" }).click();
    await expect(
      reviewSection.getByText(/at least 10 characters/i),
    ).toBeVisible();

    // Valid 5-star review publishes immediately and switches to Your review.
    await reviewSection.getByLabel("Public review").fill(reviewComment);
    const submitReviewPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/bookings/${highBookingId}/review`) &&
        response.request().method() === "POST",
    );
    await reviewSection.getByRole("button", { name: "Submit review" }).click();
    expect((await submitReviewPromise).status()).toBe(201);

    const submittedSection = page.getByRole("region", { name: "Your review" });
    await expect(submittedSection).toBeVisible();
    await expect(
      submittedSection.getByText("Reviewed", { exact: true }),
    ).toBeVisible();
    await expect(submittedSection.getByText(reviewComment)).toBeVisible();

    // Reloading keeps Your review and does not show the form again.
    await page.reload();
    await expect(
      page.getByRole("region", { name: "Your review" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Submit review" }),
    ).toHaveCount(0);

    // Direct API duplicate review is blocked with 409 REVIEW_ALREADY_EXISTS.
    const duplicateReviewResponse = await guestCtx.post(
      `/api/v1/bookings/${highBookingId}/review`,
      {
        data: {
          rating: 4,
          comment: "Attempting a second review for the same completed stay.",
        },
      },
    );
    expect(duplicateReviewResponse.status()).toBe(409);
    const duplicateBody = (await duplicateReviewResponse.json()) as {
      error: { code: string };
    };
    expect(duplicateBody.error.code).toBe("REVIEW_ALREADY_EXISTS");

    // Listing Detail reflects 5.0 (1 review) and displays the guest's review content.
    await page.goto(`/listings/${highListingId}`);
    await expect(page.getByText("5.0 (1 review)")).toBeVisible();
    const reviewsRegion = page.getByRole("region", {
      name: /5\.0 · 1 review/,
    });
    await expect(reviewsRegion).toBeVisible();
    await expect(reviewsRegion.getByText(reviewComment)).toBeVisible();
    await expect(reviewsRegion.getByText(guestName)).toBeVisible();

    // Explore Top rated (rating_desc) places the 5.0 stay ahead of the 3.0 stay.
    await page.goto(`/?q=${encodeURIComponent(tag)}`);
    const sortResponsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/listings") &&
        response.url().includes("sort=rating_desc") &&
        response.request().method() === "GET" &&
        response.status() === 200,
    );
    await page.getByLabel("Sort by").selectOption("rating_desc");
    await sortResponsePromise;

    const sortedCards = page.getByRole("main").getByRole("article");
    await expect(sortedCards).toHaveCount(2);
    await expect(sortedCards.first()).toHaveAttribute(
      "aria-label",
      highRatedTitle,
    );
    await expect(sortedCards.last()).toHaveAttribute(
      "aria-label",
      lowRatedTitle,
    );
  });

  test("AC-P0-8.3 & AC-P0-7.2: Host receives new_review notification and Mailpit email, posts public reply on /host/reviews visible across pages, and Guest reply is blocked 403", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Claire Host ${tag}`;
    const guestName = `Noah Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p12-s3-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p12-s3-guest-${tag}`);
    const listingTitle = `Harbor Breeze Flat ${tag}`;
    const reviewComment = `Warm hospitality, walkable neighborhood, and great coffee setup for ${tag}.`;
    const hostReplyText = `Thank you so much ${guestName}! We loved hosting you at ${listingTitle}.`;

    const [hostCtx, guestCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: hostName,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: guestName,
        email: guestEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Boston",
      neighborhood: "Back Bay",
      fullAddress: `240 Newbury St ${tag}`,
      checkInInstructions: `Lockbox ${tag}-4410`,
    });

    const bookingId = await createCompletedBookingViaApi(
      request,
      hostCtx,
      guestCtx,
      {
        listingId,
        checkIn: `${stayMonth}-14`,
        checkOut: `${stayMonth}-16`,
        afterCheckOutIso: `${stayMonth}-17T00:00:00.000Z`,
      },
    );

    const createReviewResponse = await guestCtx.post(
      `/api/v1/bookings/${bookingId}/review`,
      {
        data: {
          rating: 4,
          comment: reviewComment,
        },
      },
    );
    expect(createReviewResponse.status()).toBe(201);
    const createdReviewPayload = (await createReviewResponse.json()) as {
      review: { id: string };
    };
    const reviewId = createdReviewPayload.review.id;

    // Guest cannot post a host reply to their own review (403 FORBIDDEN).
    const guestReplyAttempt = await guestCtx.post(
      `/api/v1/reviews/${reviewId}/reply`,
      {
        data: { host_reply: "Guest attempting to impersonate host reply." },
      },
    );
    expect(guestReplyAttempt.status()).toBe(403);
    const guestReplyError = (await guestReplyAttempt.json()) as {
      error: { code: string };
    };
    expect(guestReplyError.error.code).toBe("FORBIDDEN");

    // Poll Mailpit for the unique reviewComment so earlier booking_requested/completed emails for the same listing cannot match first.
    const mailpitEmail = await waitForMailpitMessageMatching(
      request,
      hostEmail,
      reviewComment,
    );
    expect(`${mailpitEmail.Subject}\n${mailpitEmail.Text}`).toContain(
      listingTitle,
    );

    // Sign in Host and Guest in parallel using an isolated browser context for Guest.
    const guestBrowserCtx = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
    });
    browserContextsToClose.push(guestBrowserCtx);
    const guestPage = await guestBrowserCtx.newPage();

    await page.setViewportSize(DESKTOP_VIEWPORT);
    await Promise.all([
      signInViaUi(page, hostEmail, TEST_PASSWORD),
      signInViaUi(guestPage, guestEmail, TEST_PASSWORD),
    ]);

    // Host checks /notifications, opens new_review deep-link to /listings/[id].
    await page.goto("/notifications");
    const notificationsRegion = page.getByRole("region", {
      name: "Your notifications",
    });
    const newReviewNotification = notificationsRegion.getByRole("article", {
      name: `New 4-star review: ${listingTitle}`,
    });
    await expect(newReviewNotification).toBeVisible();
    await expect(newReviewNotification).toHaveAttribute("data-unread", "true");

    const markReadPromise = page.waitForResponse(
      (response) =>
        /\/api\/v1\/notifications\/[^/]+\/read$/.test(response.url()) &&
        response.request().method() === "POST",
    );
    await newReviewNotification
      .getByRole("button", { name: "Open listing" })
      .click();
    expect((await markReadPromise).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/listings/${listingId}$`));

    // Host opens /host/reviews via primary nav and posts a public reply.
    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Reviews", exact: true })
      .click();
    await expect(page).toHaveURL(/\/host\/reviews$/);

    const hostReviewsRegion = page.getByRole("region", {
      name: "Guest reviews for your listings",
    });
    const reviewCard = hostReviewsRegion.getByRole("article", {
      name: `Review for ${listingTitle} by ${guestName}`,
    });
    await expect(reviewCard).toBeVisible();
    await expect(
      reviewCard.getByText("Needs reply", { exact: true }),
    ).toBeVisible();

    await reviewCard.getByLabel("Public reply").fill(hostReplyText);
    const postReplyPromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/reviews/${reviewId}/reply`) &&
        response.request().method() === "POST",
    );
    await reviewCard.getByRole("button", { name: "Post public reply" }).click();
    expect((await postReplyPromise).status()).toBe(200);

    await expect(
      reviewCard.getByText("Host response", { exact: true }),
    ).toBeVisible();
    await expect(reviewCard.getByText(hostReplyText)).toBeVisible();
    await expect(
      reviewCard.getByText("Replied", { exact: true }),
    ).toBeVisible();

    // Second host reply via API is blocked with 409 HOST_REPLY_ALREADY_EXISTS.
    const duplicateReplyResponse = await hostCtx.post(
      `/api/v1/reviews/${reviewId}/reply`,
      {
        data: { host_reply: "Trying to overwrite the original public reply." },
      },
    );
    expect(duplicateReplyResponse.status()).toBe(409);
    const duplicateReplyBody = (await duplicateReplyResponse.json()) as {
      error: { code: string };
    };
    expect(duplicateReplyBody.error.code).toBe("HOST_REPLY_ALREADY_EXISTS");

    // Host sees the published reply on /listings/[id], and Guest sees it on /trips/[id].
    await Promise.all([
      page.goto(`/listings/${listingId}`),
      guestPage.goto(`/trips/${bookingId}`),
    ]);

    await expect(page.getByText("Host response", { exact: true })).toBeVisible();
    await expect(page.getByText(hostReplyText)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reply to review" }),
    ).toHaveCount(0);

    const guestReviewSection = guestPage.getByRole("region", {
      name: "Your review",
    });
    await expect(
      guestReviewSection.getByText("Host response", { exact: true }),
    ).toBeVisible();
    await expect(guestReviewSection.getByText(hostReplyText)).toBeVisible();
  });

  test("Mobile 375x812: /wishlist, /listings/[id], /trips/[id], and /host/reviews have zero horizontal overflow and recover from network failures via Retry", async ({
    page,
    browser,
    request,
    playwright,
  }) => {
    const tag = uniqueTag();
    const stayMonth = getUtcMonthOffset(BOOKING_MONTH_OFFSET);
    const hostName = `Sienna Host ${tag}`;
    const guestName = `Ethan Guest ${tag}`;
    const hostEmail = uniqueEmail(`e2e-p12-s4-host-${tag}`);
    const guestEmail = uniqueEmail(`e2e-p12-s4-guest-${tag}`);
    const listingTitle = `Oakwood Garden Loft ${tag}`;
    const reviewComment = `Bright space, clean linen, and responsive communication for ${tag}.`;
    const hostReplyText = `Glad you enjoyed your stay at ${listingTitle}!`;

    const [hostCtx, guestCtx] = await Promise.all([
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: hostName,
        email: hostEmail,
        password: TEST_PASSWORD,
        switchToHost: true,
      }),
      createAccountContext(playwright.request, apiContextsToDispose, {
        fullName: guestName,
        email: guestEmail,
        password: TEST_PASSWORD,
      }),
    ]);

    const listingId = await seedPublishedListing(hostCtx, {
      title: listingTitle,
      city: "Austin",
      neighborhood: "South Congress",
      fullAddress: `1705 S Congress Ave ${tag}`,
      checkInInstructions: `Smart lock ${tag}-5520`,
    });

    const [bookingId, addFavResponse] = await Promise.all([
      createCompletedBookingViaApi(request, hostCtx, guestCtx, {
        listingId,
        checkIn: `${stayMonth}-18`,
        checkOut: `${stayMonth}-20`,
        afterCheckOutIso: `${stayMonth}-21T00:00:00.000Z`,
      }),
      guestCtx.put(`/api/v1/favorites/${listingId}`),
    ]);
    expect(addFavResponse.status()).toBe(200);

    const createReviewResponse = await guestCtx.post(
      `/api/v1/bookings/${bookingId}/review`,
      {
        data: {
          rating: 5,
          comment: reviewComment,
        },
      },
    );
    expect(createReviewResponse.status()).toBe(201);
    const reviewPayload = (await createReviewResponse.json()) as {
      review: { id: string };
    };
    const reviewId = reviewPayload.review.id;

    const hostBrowserCtx = await browser.newContext({
      viewport: MOBILE_VIEWPORT,
    });
    browserContextsToClose.push(hostBrowserCtx);
    const hostPage = await hostBrowserCtx.newPage();

    await page.setViewportSize(MOBILE_VIEWPORT);
    await Promise.all([
      signInViaUi(page, guestEmail, TEST_PASSWORD),
      signInViaUi(hostPage, hostEmail, TEST_PASSWORD),
    ]);

    // 1. Mobile /wishlist: zero overflow + network failure Retry on favorite toggle.
    await page.goto("/wishlist");
    const wishlistSection = page.getByRole("region", { name: "Saved stays" });
    const wishlistCard = wishlistSection.getByRole("article", {
      name: listingTitle,
    });
    await expect(wishlistCard).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const favoriteButton = wishlistCard.getByRole("button", {
      name: "Remove from wishlist",
    });
    const favBox = await favoriteButton.boundingBox();
    expect(favBox?.height ?? 0).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);

    const favoriteRoutePattern = new RegExp(
      `/api/v1/favorites/${listingId}$`,
    );
    await page.route(favoriteRoutePattern, async (route) => {
      if (route.request().method() === "DELETE") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await favoriteButton.click();
    const favAlert = wishlistCard.getByRole("alert");
    await expect(favAlert).toBeVisible();
    const favRetryBtn = favAlert.getByRole("button", { name: "Retry" });
    const favRetryBox = await favRetryBtn.boundingBox();
    expect(favRetryBox?.height ?? 0).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );

    await page.unroute(favoriteRoutePattern);
    const favRetryPromise = page.waitForResponse(
      (response) =>
        favoriteRoutePattern.test(response.url()) &&
        response.request().method() === "DELETE",
    );
    await favRetryBtn.click();
    expect((await favRetryPromise).status()).toBe(200);
    await expect(
      wishlistSection.getByRole("heading", { name: "No saved stays yet" }),
    ).toBeVisible();

    // 2. Mobile /listings/[id] and /trips/[id]: zero horizontal overflow.
    await page.goto(`/listings/${listingId}`);
    await expect(page.getByText(reviewComment)).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.goto(`/trips/${bookingId}`);
    await expect(
      page.getByRole("region", { name: "Your review" }),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // 3. Mobile /host/reviews: zero overflow + network failure Retry on host reply submit.
    await hostPage.goto("/host/reviews");
    const hostReviewsRegion = hostPage.getByRole("region", {
      name: "Guest reviews for your listings",
    });
    const hostReviewCard = hostReviewsRegion.getByRole("article", {
      name: `Review for ${listingTitle} by ${guestName}`,
    });
    await expect(hostReviewCard).toBeVisible();
    await expectNoHorizontalOverflow(hostPage);

    const replyRoutePattern = new RegExp(`/api/v1/reviews/${reviewId}/reply$`);
    await hostPage.route(replyRoutePattern, async (route) => {
      if (route.request().method() === "POST") {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await hostReviewCard.getByLabel("Public reply").fill(hostReplyText);
    await hostReviewCard
      .getByRole("button", { name: "Post public reply" })
      .click();

    const replyAlert = hostReviewCard.getByRole("alert");
    await expect(replyAlert).toBeVisible();
    const replyRetryBtn = replyAlert.getByRole("button", { name: "Retry" });
    const replyRetryBox = await replyRetryBtn.boundingBox();
    expect(replyRetryBox?.height ?? 0).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );

    await hostPage.unroute(replyRoutePattern);
    const replyRetryPromise = hostPage.waitForResponse(
      (response) =>
        replyRoutePattern.test(response.url()) &&
        response.request().method() === "POST",
    );
    await replyRetryBtn.click();
    expect((await replyRetryPromise).status()).toBe(200);

    await expect(replyAlert).toBeHidden();
    await expect(hostReviewCard.getByText(hostReplyText)).toBeVisible();
    await expect(
      hostReviewCard.getByText("Replied", { exact: true }),
    ).toBeVisible();
  });
});
