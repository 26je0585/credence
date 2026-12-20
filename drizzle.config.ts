
import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

const migrationDatabaseUrl = process.env.DATABASE_URL_UNPOOLED;

if (!migrationDatabaseUrl) {
  throw new Error(
    "DATABASE_URL_UNPOOLED is missing. Add the direct Neon connection string to .env.local.",
  );
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: migrationDatabaseUrl,
  },
});
