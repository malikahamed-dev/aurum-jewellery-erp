/**
 * Local PostgreSQL for development and testing.
 * Runs a real PostgreSQL server from the embedded-postgres binaries on port 55432.
 * Production uses a managed PostgreSQL instance via DATABASE_URL.
 */
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PG_PORT ?? 55432);
const USER = process.env.PG_USER ?? "aurum";
const PASSWORD = process.env.PG_PASSWORD ?? "aurum";
const DATABASE = process.env.PG_DATABASE ?? "aurum";
const dataDir = path.resolve(process.cwd(), ".pgdata");

async function main() {
  const alreadyInitialised = fs.existsSync(path.join(dataDir, "PG_VERSION"));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: USER,
    password: PASSWORD,
    port: PORT,
    persistent: true,
    autoRehydrateSymlinks: true,
    // UTF8 so rupee signs, em dashes and Indian language text can be stored.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
  });

  if (!alreadyInitialised) {
    console.log("Initialising local PostgreSQL cluster…");
    await pg.initialise();
  }

  await pg.start();

  try {
    await pg.createDatabase(DATABASE);
    console.log(`Created database "${DATABASE}"`);
  } catch {
    // Database already exists — that is the normal case on subsequent runs.
  }

  console.log(`PostgreSQL ready on 127.0.0.1:${PORT}/${DATABASE}`);
  console.log("Press Ctrl+C to stop.");

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    try {
      await pg.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // Keep the process alive while the server runs.
  setInterval(() => {}, 60_000);
}

main().catch((err) => {
  console.error("Failed to start embedded PostgreSQL:", err);
  process.exit(1);
});
