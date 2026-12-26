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
 * Existing limits use identity-only keys except address scopes.
 * Login failure keys combine the normalized account identity with the
 * client IP; their separate address buckets are keyed by IP only.
 */
export function createRateLimitKey(
  request: Request,
  scope: string,
  identity: string,
): string {
  const address = getClientAddress(request);
  const isFailureAddressScope = scope.endsWith("-failure-address");
  const isFailureAccountScope = !isFailureAddressScope && scope.endsWith("-failure");
  const isAddressScope = scope.endsWith("-address");
  const keyType = isFailureAddressScope || isAddressScope
    ? "address"
    : isFailureAccountScope
      ? "account-and-address"
      : "identity";
  const subject = isFailureAddressScope || isAddressScope
    ? address
    : isFailureAccountScope
      ? identity.trim().toLowerCase() + "\u0000" + address
      : identity.trim().toLowerCase();

  return createHash("sha256")
    .update(scope + "\u0000" + keyType + "\u0000" + subject)
    .digest("hex");
}
