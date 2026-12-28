import { logSafeError } from "@/lib/safe-logger";

import QRCode from "qrcode";

const EMAIL_WEBHOOK_TIMEOUT_MS = 8_000;

type ParticipantTicketEmailInput = {
  to: string;
  attendeeName: string;
  eventTitle: string;
  eventStartsAt: Date;
  venue: string | null;
  ticketCode: string;
};

type ParticipantCheckInEmailInput = {
  to: string;
  attendeeName: string;
  eventTitle: string;
  eventStartsAt: Date;
  venue: string | null;
  checkedInAt: Date;
  confirmationUrl: string;
  disputeUrl: string;
};

type ParticipantCertificateEmailInput = {
  to: string;
  attendeeName: string;
  eventTitle: string;
  eventStartsAt: Date;
  venue: string | null;
  certificateNumber: string;
  pdfBase64: string;
  feedbackUrl: string;
};

function isEmailServiceSuccessful(responseText: string): boolean {
  try {
    const result: unknown = JSON.parse(responseText);

    return (
      typeof result === "object" &&
      result !== null &&
      "success" in result &&
      result.success === true
    );
  } catch {
    return false;
  }
}

function getEmailConfiguration() {
  return {
    webhookUrl: process.env.CREDENCE_EMAIL_WEBHOOK_URL,
    sharedSecret: process.env.CREDENCE_EMAIL_SHARED_SECRET,
  };
}

export async function getDailyEmailQuota(): Promise<number | null> {
  const { webhookUrl, sharedSecret } = getEmailConfiguration();

  if (!webhookUrl || !sharedSecret) {
    return null;
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "follow",
      cache: "no-store",
      body: JSON.stringify({
        secret: sharedSecret,
        action: "quota_status",
      }),
    });

    if (!response.ok) return null;

    const result: unknown = await response.json();
    if (
      typeof result !== "object" ||
      result === null ||
      !("success" in result) ||
      result.success !== true ||
      !("remainingRecipients" in result) ||
      typeof result.remainingRecipients !== "number" ||
      !Number.isFinite(result.remainingRecipients) ||
      result.remainingRecipients < 0
    ) {
      return null;
    }

    return Math.floor(result.remainingRecipients);
  } catch (error) {
    logSafeError("Unable to retrieve Gmail daily quota", error);
    return null;
  }
}

export async function sendParticipantTicketEmail(
  input: ParticipantTicketEmailInput,
): Promise<boolean> {
  const { webhookUrl, sharedSecret } = getEmailConfiguration();

  if (!webhookUrl || !sharedSecret) {
    console.error("Participant ticket email configuration is missing.");
    return false;
  }

  try {
    const qrBuffer = await QRCode.toBuffer(input.ticketCode, {
      type: "png",
      width: 280,
      margin: 2,
      errorCorrectionLevel: "H",
    });

    const eventDate = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(input.eventStartsAt);

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      redirect: "follow",
      cache: "no-store",
      // Bound the request so a stalled email provider cannot hold the API open.
      signal: AbortSignal.timeout(EMAIL_WEBHOOK_TIMEOUT_MS),
      body: JSON.stringify({
        secret: sharedSecret,
        to: input.to,
        attendeeName: input.attendeeName,
        eventTitle: input.eventTitle,
        eventDate,
        venue: input.venue ?? "To be announced",
        ticketCode: input.ticketCode,
        qrBase64: qrBuffer.toString("base64"),
      }),
    });

    const responseText = await response.text();

    return (
      response.ok &&
      isEmailServiceSuccessful(responseText)
    );
  } catch (error) {
    logSafeError("Participant ticket email failed", error);
    return false;
  }
}

export async function sendParticipantCheckInEmail(
  input: ParticipantCheckInEmailInput,
): Promise<boolean> {
  const { webhookUrl, sharedSecret } = getEmailConfiguration();

  if (!webhookUrl || !sharedSecret) {
    console.error("Check-in email configuration is missing.");
    return false;
  }

  try {
    const eventDate = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "long",
      timeZone: "Asia/Kolkata",
    }).format(input.eventStartsAt);

    const checkInTime = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(input.checkedInAt);

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      redirect: "follow",
      cache: "no-store",
      // Bound the request so a stalled email provider cannot hold the API open.
      signal: AbortSignal.timeout(EMAIL_WEBHOOK_TIMEOUT_MS),
      body: JSON.stringify({
        secret: sharedSecret,
        emailType: "checkin_confirmation",
        to: input.to,
        attendeeName: input.attendeeName,
        eventTitle: input.eventTitle,
        eventDate,
        venue: input.venue ?? "To be announced",
        checkInTime,
        confirmationUrl: input.confirmationUrl,
        disputeUrl: input.disputeUrl,
      }),
    });

    const responseText = await response.text();

    return (
      response.ok &&
      isEmailServiceSuccessful(responseText)
    );
  } catch (error) {
    logSafeError("Check-in confirmation email failed", error);
    return false;
  }
}

export async function sendParticipantCertificateEmail(
  input: ParticipantCertificateEmailInput,
): Promise<boolean> {
  const { webhookUrl, sharedSecret } = getEmailConfiguration();

  if (!webhookUrl || !sharedSecret) {
    console.error("Certificate email configuration is missing.");
    return false;
  }

  try {
    const eventDate = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "long",
      timeZone: "Asia/Kolkata",
    }).format(input.eventStartsAt);

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      redirect: "follow",
      cache: "no-store",
      // Bound the request so a stalled email provider cannot hold the API open.
      signal: AbortSignal.timeout(EMAIL_WEBHOOK_TIMEOUT_MS),
      body: JSON.stringify({
        secret: sharedSecret,
        emailType: "certificate_delivery",
        to: input.to,
        attendeeName: input.attendeeName,
        eventTitle: input.eventTitle,
        eventDate,
        venue: input.venue ?? "To be announced",
        certificateNumber: input.certificateNumber,
        pdfBase64: input.pdfBase64,
        feedbackUrl: input.feedbackUrl,
      }),
    });

    const responseText = await response.text();

    return (
      response.ok &&
      isEmailServiceSuccessful(responseText)
    );
  } catch (error) {
    logSafeError("Certificate email failed", error);
    return false;
  }
}
