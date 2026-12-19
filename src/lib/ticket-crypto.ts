
import { createHash, randomBytes } from "node:crypto";

// Generate a secure 128-bit ticket credential.
export function generateTicketCode(): string {
  return randomBytes(16).toString("hex");
}

// Generate a secure one-time confirmation token.
export function generateConfirmationToken(): string {
  return randomBytes(32).toString("hex");
}

// Store only the SHA-256 hash of a credential.
export function hashTicketCode(value: string): string {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}
