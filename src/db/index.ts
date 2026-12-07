import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import * as schema from "./schema";

// Get the database connection string
const databaseUrl = process.env.DATABASE_URL;

// Check whether the connection string exists
if (!databaseUrl) {
  throw new Error("DATABASE_URL is missing");
}

// Create the Neon connection
const sql = neon(databaseUrl);

// Initialize Drizzle
export const db = drizzle({
  client: sql,
  schema,
});