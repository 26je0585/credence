export type CertificateDisputeBlockReason = "review-required" | "invalid";

/**
 * Organizer review is separate from the participant's original response.
 * A disputed check-in is eligible only after an explicit organizer clearance.
 */
export function getCertificateDisputeBlockReason(
  response: string | null | undefined,
  resolution: string | null | undefined,
): CertificateDisputeBlockReason | null {
  if (response !== "disputed" || resolution === "cleared") {
    return null;
  }

  return resolution === "invalid" ? "invalid" : "review-required";
}
