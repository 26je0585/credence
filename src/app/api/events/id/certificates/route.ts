
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFPage,
  type PDFFont,
} from "pdf-lib";
import { z } from "zod";
import QRCode from "qrcode";

import { db } from "@/db";
import {
  certificates,
  checkIns,
  events,
  registrations,
} from "@/db/schema";
import { getCurrentOrganizer } from "@/lib/auth";
import { sendParticipantCertificateEmail } from "@/lib/ticket-email";

export const runtime = "nodejs";

const certificateSchema = z.object({
  eventId: z.string().uuid(),
  registrationId: z.string().uuid(),
});

function drawCenteredText(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
  maxWidth = 740,
) {
  let fontSize = size;

  while (
    font.widthOfTextAtSize(text, fontSize) > maxWidth &&
    fontSize > 14
  ) {
    fontSize -= 2;
  }

  const textWidth = font.widthOfTextAtSize(text, fontSize);

  page.drawText(text, {
    x: (842 - textWidth) / 2,
    y,
    size: fontSize,
    font,
    color,
  });
}

async function generateCertificatePdf(input: {
  attendeeName: string;
  eventTitle: string;
  eventStartsAt: Date;
  venue: string | null;
  certificateNumber: string;
  issuedAt: Date;
  verificationUrl: string;
}) {
  const pdf = await PDFDocument.create();

  pdf.setTitle(`Certificate - ${input.attendeeName}`);
  pdf.setSubject(`Certificate for ${input.eventTitle}`);

  const page = pdf.addPage([842, 595]);

  const normalFont = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);

  const navy = rgb(0.12, 0.17, 0.35);
  const blue = rgb(0.20, 0.34, 0.72);
  const grey = rgb(0.35, 0.38, 0.45);

  page.drawRectangle({
    x: 25,
    y: 25,
    width: 792,
    height: 545,
    color: rgb(1, 1, 1),
    borderColor: navy,
    borderWidth: 3,
  });

  page.drawRectangle({
    x: 39,
    y: 39,
    width: 764,
    height: 517,
    borderColor: blue,
    borderWidth: 1,
  });

  drawCenteredText(
    page,
    "CREDENCE",
    505,
    boldFont,
    18,
    blue,
  );

  drawCenteredText(
    page,
    "CERTIFICATE OF PARTICIPATION",
    445,
    boldFont,
    31,
    navy,
  );

  drawCenteredText(
    page,
    "This certificate is proudly presented to",
    385,
    normalFont,
    17,
    grey,
  );

  drawCenteredText(
    page,
    input.attendeeName,
    325,
    boldFont,
    38,
    blue,
  );

  drawCenteredText(
    page,
    "for successfully attending and participating in",
    280,
    normalFont,
    16,
    grey,
  );

  drawCenteredText(
    page,
    input.eventTitle,
    235,
    boldFont,
    24,
    navy,
  );

  const eventDate = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeZone: "Asia/Kolkata",
  }).format(input.eventStartsAt);

  const issuedDate = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "long",
    timeZone: "Asia/Kolkata",
  }).format(input.issuedAt);

  drawCenteredText(
    page,
    `Event date: ${eventDate}`,
    180,
    normalFont,
    13,
    grey,
  );

  drawCenteredText(
    page,
    `Venue: ${input.venue || "Not specified"}`,
    157,
    normalFont,
    13,
    grey,
  );

  page.drawLine({
    start: { x: 290, y: 112 },
    end: { x: 552, y: 112 },
    thickness: 1,
    color: navy,
  });

  drawCenteredText(
    page,
    "CREDENCE EVENT MANAGEMENT",
    91,
    boldFont,
    12,
    navy,
  );

  page.drawText(
    `Certificate ID: ${input.certificateNumber}`,
    {
      x: 55,
      y: 55,
      size: 9,
      font: normalFont,
      color: grey,
    },
  );

  page.drawText(`Issued: ${issuedDate}`, {
    x: 650,
    y: 55,
    size: 9,
    font: normalFont,
    color: grey,
  });

  // Embed a QR code that opens the public certificate verification page.
  const verificationQr = await QRCode.toBuffer(input.verificationUrl, {
    type: "png",
    errorCorrectionLevel: "M",
    width: 360,
    margin: 1,
    color: {
      dark: "#172554",
      light: "#FFFFFFFF",
    },
  });

  const qrImage = await pdf.embedPng(verificationQr);

  page.drawImage(qrImage, {
    x: 700,
    y: 430,
    width: 100,
    height: 100,
  });

  page.drawText("SCAN TO VERIFY", {
    x: 700,
    y: 415,
    size: 7,
    font: boldFont,
    color: blue,
  });

  return Buffer.from(await pdf.save());
}

export async function POST(request: NextRequest) {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 },
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request." },
        { status: 400 },
      );
    }

    const parsed = certificateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid certificate request." },
        { status: 400 },
      );
    }

    const { eventId, registrationId } = parsed.data;

    // Verify that this event belongs to the logged-in organizer.
    const [event] = await db
      .select({
        id: events.id,
        title: events.title,
        startsAt: events.startsAt,
        venue: events.venue,
        status: events.status,
      })
      .from(events)
      .where(
        and(
          eq(events.id, eventId),
          eq(events.organizerId, organizer.id),
        ),
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "Event not found." },
        { status: 404 },
      );
    }

    // Certificates are available only after event closure.
    if (event.status !== "closed") {
      return NextResponse.json(
        {
          error:
            "Certificates can only be issued after the event is closed.",
        },
        { status: 400 },
      );
    }

    // Only successfully checked-in participants are eligible.
    const [participant] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
      })
      .from(registrations)
      .innerJoin(
        checkIns,
        eq(checkIns.registrationId, registrations.id),
      )
      .where(
        and(
          eq(registrations.id, registrationId),
          eq(registrations.eventId, event.id),
          eq(checkIns.eventId, event.id),
        ),
      )
      .limit(1);

    if (!participant) {
      return NextResponse.json(
        {
          error:
            "This participant has not checked in and is not eligible for a certificate.",
        },
        { status: 400 },
      );
    }

    // Create one certificate record per participant per event.
    await db
      .insert(certificates)
      .values({
        eventId: event.id,
        registrationId: participant.id,
        certificateNumber: `CRD-${randomBytes(12)
          .toString("hex")
          .toUpperCase()}`,
      })
      .onConflictDoNothing();

    // Reuse the existing certificate number on retries.
    const [certificate] = await db
      .select()
      .from(certificates)
      .where(
        and(
          eq(certificates.registrationId, participant.id),
          eq(certificates.eventId, event.id),
        ),
      )
      .limit(1);

    if (!certificate) {
      return NextResponse.json(
        { error: "Unable to create the certificate record." },
        { status: 500 },
      );
    }

    // Use the configured public application URL when available. This avoids
    // embedding a private/local server hostname in certificates issued online.
    const appBaseUrl = (
      process.env.CREDENCE_APP_URL || request.nextUrl.origin
    ).replace(/\/+$/, "");

    const verificationUrl = `${appBaseUrl}/verify/${encodeURIComponent(
      certificate.certificateNumber,
    )}`;

    // Generate the PDF with its public verification QR code.
    const pdfBuffer = await generateCertificatePdf({
      attendeeName: participant.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      certificateNumber: certificate.certificateNumber,
      issuedAt: certificate.issuedAt,
      verificationUrl,
    });

    // Send the PDF as an email attachment through Google Apps Script.
    const emailSent = await sendParticipantCertificateEmail({
      to: participant.attendeeEmail,
      attendeeName: participant.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      certificateNumber: certificate.certificateNumber,
      pdfBase64: pdfBuffer.toString("base64"),
    });

    if (!emailSent) {
      return NextResponse.json(
        {
          error:
            "The certificate was generated, but its email could not be sent. Please retry the email.",
          certificateNumber: certificate.certificateNumber,
        },
        { status: 502 },
      );
    }

    // Record successful email delivery.
    await db
      .update(certificates)
      .set({
        emailSentAt: new Date(),
      })
      .where(eq(certificates.id, certificate.id));

    return NextResponse.json({
      message: "Certificate generated and emailed successfully.",
      certificateNumber: certificate.certificateNumber,
      verificationUrl,
      emailSent: true,
    });
  } catch (error) {
    console.error("Certificate generation error:", error);

    return NextResponse.json(
      { error: "Unable to generate the certificate." },
      { status: 500 },
    );
  }
}
