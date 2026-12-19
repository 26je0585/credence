
import QRCode from "qrcode";

type ParticipantTicketEmailPayload = {
  to: string;
  attendeeName: string;
  eventTitle: string;
  eventStartsAt: Date;
  venue: string;
  ticketCode: string;
};

export async function sendParticipantTicketEmail(
  payload: ParticipantTicketEmailPayload
): Promise<boolean> {
  const webhookUrl = process.env.CREDENCE_EMAIL_WEBHOOK_URL;
  const sharedSecret = process.env.CREDENCE_EMAIL_SHARED_SECRET;

  if (!webhookUrl || !sharedSecret) {
    console.error("Credence email service is not configured.");
    return false;
  }

  try {
    const qrBuffer = await QRCode.toBuffer(payload.ticketCode, {
      type: "png",
      width: 280,
      margin: 2,
      errorCorrectionLevel: "H",
    });

    const eventDate = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(payload.eventStartsAt);

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      redirect: "follow",
      cache: "no-store",
      body: JSON.stringify({
        secret: sharedSecret,
        to: payload.to,
        attendeeName: payload.attendeeName,
        eventTitle: payload.eventTitle,
        eventDate,
        venue: payload.venue,
        ticketCode: payload.ticketCode,
        qrBase64: qrBuffer.toString("base64"),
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
    console.error("Participant ticket email failed:", error);
    return false;
  }
}
