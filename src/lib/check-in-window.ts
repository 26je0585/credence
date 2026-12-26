// Check-in opens shortly before the event and stays open a little after it.
export const CHECK_IN_OPENS_BEFORE_MS = 2 * 60 * 60 * 1000;
export const CHECK_IN_CLOSES_AFTER_MS = 2 * 60 * 60 * 1000;

export function checkInWindowError(
  startsAt: Date,
  endsAt: Date,
  now: Date = new Date(),
): string | null {
  if (now.getTime() < startsAt.getTime() - CHECK_IN_OPENS_BEFORE_MS) {
    return "Check-in opens 2 hours before the event starts.";
  }

  if (now.getTime() > endsAt.getTime() + CHECK_IN_CLOSES_AFTER_MS) {
    return "Check-in closed 2 hours after the event ended.";
  }

  return null;
}
