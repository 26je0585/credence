import { createHash } from "node:crypto";

function getClientAddress(request: Request): string {
  const directAddress =
    request.headers.get("x-real-ip") ||
    request.headers.get("cf-connecting-ip");

  if (directAddress) {
    return directAddress.trim();
  }

  const forwardedAddress = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();

  return forwardedAddress || "unknown";
}

/**
 * Rate-limit scopes ending in "-address" are keyed by client IP only.
 * All other scopes are keyed by normalized identity only.
 *
 * This keeps an account's attempt counter shared across IP addresses while
 * maintaining a separate per-IP ceiling for the scopes that use "-address".
 */
export function createRateLimitKey(
  request: Request,
  scope: string,
  identity: string,
): string {
  const isAddressScope = scope.endsWith("-address");
  const keyType = isAddressScope ? "address" : "identity";
  const subject = isAddressScope
    ? getClientAddress(request)
    : identity.trim().toLowerCase();

  return createHash("sha256")
    .update(`${scope}\u0000${keyType}\u0000${subject}`)
    .digest("hex");
}
