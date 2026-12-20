import QRCode from "qrcode";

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
};

function isEmailServiceSuccessful(
  responseText: string,
): boolean {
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

export async function sendParticipantTicketEmail(
  input: ParticipantTicketEmailInput,
): Promise<boolean> {
  const webhookUrl = process.env.CREDENCE_EMAIL_WEBHOOK_URL;
  const sharedSecret = process.env.CREDENCE_EMAIL_SHARED_SECRET;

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
    console.error("Participant ticket email failed:", error);
    return false;
  }
}

export async function sendParticipantCheckInEmail(
  input: ParticipantCheckInEmailInput,
): Promise<boolean> {
  const webhookUrl = process.env.CREDENCE_EMAIL_WEBHOOK_URL;
  const sharedSecret = process.env.CREDENCE_EMAIL_SHARED_SECRET;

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
      body: JSON.stringify({
        secret: sharedSecret,
        emailType: "checkin_confirmation",
        to: input.to,
        attendeeName: input.attendeeName,
        eventTitle: input.eventTitle,
        eventDate,
        venue: input.venue ?? "To be announced",
        checkInTime,
      }),
    });

    const responseText = await response.text();

    const emailSent =
      response.ok &&
      isEmailServiceSuccessful(responseText);

    if (!emailSent) {
      console.error(
        "Check-in confirmation email service reported a failure.",
        response.status,
      );
    }

    return emailSent;
  } catch (error) {
    console.error("Check-in confirmation email failed:", error);
    return false;
  }
}