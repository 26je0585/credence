export type OrganizerApprovalStatus = "pending" | "approved" | "rejected";

export function canAccessOrganizerWorkspace(
  status: OrganizerApprovalStatus,
): boolean {
  return status === "approved";
}

export function organizerApprovalMessage(
  status: OrganizerApprovalStatus,
): string | null {
  if (status === "pending") {
    return "Your organizer request is awaiting administrator approval. You can sign in after it is approved.";
  }

  if (status === "rejected") {
    return "Your organizer request was not approved. Please contact the Credence administrator if you believe this is a mistake.";
  }

  return null;
}
