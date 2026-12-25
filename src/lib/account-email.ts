/**
 * PostgreSQL errors raised by Credence's account-email and event-state triggers.
 * Neon may expose the useful message/constraint on the error or its cause.
 */
type DatabaseErrorShape = {
  message?: unknown;
  constraint?: unknown;
  code?: unknown;
  cause?: DatabaseErrorShape;
};

function getDatabaseErrorText(error: unknown): string {
  if (typeof error !== "object" || error === null) {
    return String(error ?? "");
  }

  const databaseError = error as DatabaseErrorShape;

  return [
    databaseError.message,
    databaseError.constraint,
    databaseError.cause?.message,
    databaseError.cause?.constraint,
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
}

export function isAccountEmailRoleConflict(error: unknown): boolean {
  const details = getDatabaseErrorText(error).toLowerCase();

  return (
    details.includes("credence_email_role_conflict") ||
    details.includes("account_email_registry_role_conflict")
  );
}

export function isEventNotPublishedError(error: unknown): boolean {
  const details = getDatabaseErrorText(error).toLowerCase();

  return (
    details.includes("credence_event_not_published") ||
    details.includes("event_staff_active_requires_published_event") ||
    details.includes("staff_invitation_requires_published_event") ||
    details.includes("registration_requires_published_event") ||
    details.includes("check_in_requires_published_event")
  );
}
