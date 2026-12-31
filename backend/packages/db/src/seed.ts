import { parseConfig } from "@mini-airbnb/core";
import { createDbPool, extractSafeDbErrorMessage, pingDatabase } from "./client.js";
import { SEED_ACCOUNTS, SEED_DEMO_PASSWORD, seedDatabase } from "./seed-data.js";

async function main(): Promise<void> {
  const config = parseConfig();
  const { pool, db } = createDbPool(config.databaseUrl, { max: 2 });

  try {
    await pingDatabase(db);
    const summary = await seedDatabase({
      db,
      uploadsDir: config.uploadsDir,
    });

    console.log("[db:seed] Idempotent local demo seed complete:");
    console.log(
      [
        `  users=${summary.users}`,
        `listings=${summary.listings}`,
        `photos=${summary.listingPhotos}`,
        `blocked_dates=${summary.blockedDates}`,
        `bookings=${summary.bookings}`,
        `conversations=${summary.conversations}`,
        `messages=${summary.messages}`,
        `notifications=${summary.notifications}`,
        `favorites=${summary.favorites}`,
        `reviews=${summary.reviews}`,
        `image_files=${summary.imageFilesWritten}`,
      ].join(" | "),
    );
    console.log(`[db:seed] Local demo accounts (password: ${SEED_DEMO_PASSWORD}):`);
    for (const account of SEED_ACCOUNTS) {
      console.log(`  - ${account.email} (${account.fullName}, mode=${account.activeMode})`);
    }
  } catch (err) {
    console.error("[db:seed] failed:", extractSafeDbErrorMessage(err));
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

await main();
