// Check-in is limited by the configured opening time and the event's final end time.
export const CHECK_IN_OPENS_BEFORE_MS = 2 * 60 * 60 * 1000;
export const CHECK_IN_CLOSES_AFTER_MS = 0;

export function checkInWindowError(
  startsAt: Date,
  endsAt: Date,
  now: Date = new Date(),
): string | null {
  if (now.getTime() < startsAt.getTime() - CHECK_IN_OPENS_BEFORE_MS) {
    return "Check-in has not opened yet. Please try again closer to the event.";
  }

  if (now.getTime() >= endsAt.getTime() + CHECK_IN_CLOSES_AFTER_MS) {
    return "Check-in closes when the event ends.";
  }

  return null;
}
