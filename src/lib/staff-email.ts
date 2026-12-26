import { logSafeError } from "@/lib/safe-logger";

const EMAIL_WEBHOOK_TIMEOUT_MS = 8_000;

type StaffEmailPayload = {
  action: "staff_invitation" | "staff_assignment";
  to: string;
  eventTitle: string;
  eventDate: string;
  organizerName: string;
  staffInvitationLink?: string;
  invitationExpiresAt?: string;
};

export async function sendStaffEmail(payload: StaffEmailPayload) {
  const webhookUrl = process.env.CREDENCE_EMAIL_WEBHOOK_URL;
  const sharedSecret = process.env.CREDENCE_EMAIL_SHARED_SECRET;

  if (!webhookUrl || !sharedSecret) {
    console.error("Credence email service is not configured.");
    return false;
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      redirect: "follow",
      cache: "no-store",
      // Return control to the API route if Apps Script or Gmail stalls.
      signal: AbortSignal.timeout(EMAIL_WEBHOOK_TIMEOUT_MS),
      body: JSON.stringify({
        ...payload,
        secret: sharedSecret,
      }),
    });

    const responseText = await response.text();

    let result: unknown;

    try {
      result = JSON.parse(responseText);
    } catch {
      return false;
    }

    return (
      response.ok &&
      typeof result === "object" &&
      result !== null &&
      "success" in result &&
      result.success === true
    );
  } catch (error) {
    logSafeError("Staff email request failed", error);
    return false;
  }
}
