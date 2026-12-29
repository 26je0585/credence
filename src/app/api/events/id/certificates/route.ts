import { logSafeError } from "@/lib/safe-logger";
import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFPage,
  type PDFFont,
} from "happypdf";
import { z } from "zod";
import QRCode from "qrcode";

import { db } from "@/db";
import {
  certificates,
  checkIns,
  checkInVerifications,
  events,
  registrations,
} from "@/db/schema";
import {
  splitTextIntoScriptRuns,
  UnsupportedCertificateScriptError,
  type Script,
  type TextRun,
} from "@/lib/certificate-text";
import { getCurrentOrganizer } from "@/lib/auth";
import { sendParticipantCertificateEmail } from "@/lib/ticket-email";
import { getCertificateDisputeBlockReason } from "@/lib/certificate-dispute-eligibility";

export const runtime = "nodejs";

const certificateSchema = z.object({
  eventId: z.string().uuid(),
  registrationId: z.string().uuid(),
});

type CertificateFonts = {
  latin: PDFFont;
  telugu: PDFFont;
  devanagari: PDFFont;
};

function getRunFont(
  script: Script,
  fonts: CertificateFonts,
) {
  return fonts[script];
}

function measureTextRuns(
  runs: TextRun[],
  fonts: CertificateFonts,
  fontSize: number,
) {
  return runs.reduce((width, run) => {
    const font = getRunFont(run.script, fonts);

    return width + font.widthOfTextAtSize(run.text, fontSize);
  }, 0);
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  y: number,
  fonts: CertificateFonts,
  size: number,
  color: ReturnType<typeof rgb>,
  maxWidth = 740,
) {
  const runs = splitTextIntoScriptRuns(text);

  let fontSize = size;

  let totalWidth = measureTextRuns(
    runs,
    fonts,
    fontSize,
  );

  while (totalWidth > maxWidth && fontSize > 11) {
    fontSize -= 1;

    totalWidth = measureTextRuns(
      runs,
      fonts,
      fontSize,
    );
  }

  let x = (842 - totalWidth) / 2;

  for (const run of runs) {
    const font = getRunFont(run.script, fonts);

    const width = font.widthOfTextAtSize(
      run.text,
      fontSize,
    );

    page.drawText(run.text, {
      x,
      y,
      size: fontSize,
      font,
      color,
    });

    x += width;
  }
}

async function loadCertificateFonts(
  pdf: PDFDocument,
): Promise<CertificateFonts> {
  const fontDirectory = path.join(
    process.cwd(),
    "public",
    "fonts",
  );

  const [teluguBytes, devanagariBytes] = await Promise.all([
    readFile(
      path.join(
        fontDirectory,
        "NotoSansTelugu-Regular.ttf",
      ),
    ),
    readFile(
      path.join(
        fontDirectory,
        "NotoSansDevanagari-Regular.ttf",
      ),
    ),
  ]);

  const [latin, telugu, devanagari] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(teluguBytes, { subset: true }),
    pdf.embedFont(devanagariBytes, { subset: true }),
  ]);

  return {
    latin,
    telugu,
    devanagari,
  };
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

  const fonts = await loadCertificateFonts(pdf);

  pdf.setTitle(`Certificate - ${input.attendeeName}`);
  pdf.setSubject(`Certificate for ${input.eventTitle}`);

  const page = pdf.addPage([842, 595]);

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
    fonts,
    18,
    blue,
  );

  drawCenteredText(
    page,
    "CERTIFICATE OF PARTICIPATION",
    445,
    fonts,
    31,
    navy,
  );

  drawCenteredText(
    page,
    "This certificate is proudly presented to",
    385,
    fonts,
    17,
    grey,
  );

  drawCenteredText(
    page,
    input.attendeeName,
    325,
    fonts,
    38,
    blue,
  );

  drawCenteredText(
    page,
    "for successfully attending and participating in",
    280,
    fonts,
    16,
    grey,
  );

  drawCenteredText(
    page,
    input.eventTitle,
    235,
    fonts,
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
    fonts,
    13,
    grey,
  );

  drawCenteredText(
    page,
    `Venue: ${input.venue || "Not specified"}`,
    157,
    fonts,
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
    fonts,
    12,
    navy,
  );

  page.drawText(
    `Certificate ID: ${input.certificateNumber}`,
    {
      x: 55,
      y: 55,
      size: 9,
      font: fonts.latin,
      color: grey,
    },
  );

  page.drawText(`Issued: ${issuedDate}`, {
    x: 650,
    y: 55,
    size: 9,
    font: fonts.latin,
    color: grey,
  });

  // Embed the QR code for the public verification page.
  const verificationQr = await QRCode.toBuffer(
    input.verificationUrl,
    {
      type: "png",
      errorCorrectionLevel: "M",
      width: 360,
      margin: 1,
      color: {
        dark: "#172554",
        light: "#FFFFFFFF",
      },
    },
  );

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
    font: fonts.latin,
    color: blue,
  });

  return Buffer.from(await pdf.save());
}

async function getOwnedClosedEvent(
  eventId: string,
  organizerId: string,
) {
  const [event] = await db
    .select({
      id: events.id,
      title: events.title,
      slug: events.slug,
      startsAt: events.startsAt,
      venue: events.venue,
      status: events.status,
    })
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        eq(events.organizerId, organizerId),
      ),
    )
    .limit(1);

  if (!event) {
    return {
      event: null,
      error: "Event not found.",
    };
  }

  if (event.status !== "closed") {
    return {
      event: null,
      error: "Certificates are available only after event closure.",
    };
  }

  return {
    event,
    error: null,
  };
}

// POST: Generate or resend a certificate.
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
        { error: "Invalid certificate request." },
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

    const { event, error } = await getOwnedClosedEvent(
      eventId,
      organizer.id,
    );

    if (!event) {
      return NextResponse.json(
        { error },
        { status: 400 },
      );
    }

    const [participant] = await db
      .select({
        id: registrations.id,
        attendeeName: registrations.attendeeName,
        attendeeEmail: registrations.attendeeEmail,
        verificationResponse: checkInVerifications.response,
        disputeResolution: checkInVerifications.disputeResolution,
      })
      .from(registrations)
      .innerJoin(
        checkIns,
        and(
          eq(checkIns.registrationId, registrations.id),
          eq(checkIns.eventId, event.id),
        ),
      )
      .leftJoin(
        checkInVerifications,
        eq(checkInVerifications.checkInId, checkIns.id),
      )
      .where(
        and(
          eq(registrations.id, registrationId),
          eq(registrations.eventId, event.id),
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

    const disputeBlockReason = getCertificateDisputeBlockReason(
      participant.verificationResponse,
      participant.disputeResolution,
    );

    if (disputeBlockReason === "review-required") {
      return NextResponse.json(
        {
          error:
            "This check-in has been disputed. The event organizer must review it before a certificate can be issued.",
        },
        { status: 409 },
      );
    }

    if (disputeBlockReason === "invalid") {
      return NextResponse.json(
        {
          error:
            "The organizer marked this disputed check-in invalid. A certificate cannot be issued.",
        },
        { status: 409 },
      );
    }

    // Create only one certificate record per registration.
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

    if (certificate.revokedAt) {
      return NextResponse.json(
        {
          error:
            "This certificate has been revoked and cannot be resent. Contact the organizer for assistance.",
        },
        { status: 409 },
      );
    }

    const appBaseUrl = (
      process.env.CREDENCE_APP_URL || request.nextUrl.origin
    ).replace(/\/+$/, "");

    const verificationUrl =
      `${appBaseUrl}/verify/${encodeURIComponent(
        certificate.certificateNumber,
      )}`;

    const pdfBuffer = await generateCertificatePdf({
      attendeeName: participant.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      certificateNumber: certificate.certificateNumber,
      issuedAt: certificate.issuedAt,
      verificationUrl,
    });

    const emailSent = await sendParticipantCertificateEmail({
      to: participant.attendeeEmail,
      attendeeName: participant.attendeeName,
      eventTitle: event.title,
      eventStartsAt: event.startsAt,
      venue: event.venue,
      certificateNumber: certificate.certificateNumber,
      pdfBase64: pdfBuffer.toString("base64"),
      feedbackUrl: `${appBaseUrl}/events/${encodeURIComponent(event.slug)}/feedback`,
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
    if (error instanceof UnsupportedCertificateScriptError) {
      return NextResponse.json(
        { error: error.message },
        { status: 422 },
      );
    }

    logSafeError("Certificate generation error", error);

    return NextResponse.json(
      {
        error:
          "Unable to generate the certificate. Check that the required font assets are installed.",
      },
      { status: 500 },
    );
  }
}

// PATCH: Revoke one certificate belonging to an event owned by this organizer.
export async function PATCH(request: NextRequest) {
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
        { error: "Invalid certificate revocation request." },
        { status: 400 },
      );
    }

    const parsed = certificateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid certificate revocation details." },
        { status: 400 },
      );
    }

    const { eventId, registrationId } = parsed.data;

    const { event, error } = await getOwnedClosedEvent(
      eventId,
      organizer.id,
    );

    if (!event) {
      return NextResponse.json(
        { error },
        { status: 400 },
      );
    }

    const [revokedCertificate] = await db
      .update(certificates)
      .set({
        revokedAt: new Date(),
      })
      .where(
        and(
          eq(certificates.eventId, eventId),
          eq(certificates.registrationId, registrationId),
          isNull(certificates.revokedAt),
        ),
      )
      .returning({
        certificateNumber: certificates.certificateNumber,
        revokedAt: certificates.revokedAt,
      });

    if (!revokedCertificate) {
      const [existingCertificate] = await db
        .select({
          revokedAt: certificates.revokedAt,
        })
        .from(certificates)
        .innerJoin(
          events,
          eq(events.id, certificates.eventId),
        )
        .where(
          and(
            eq(certificates.eventId, eventId),
            eq(certificates.registrationId, registrationId),
            eq(events.organizerId, organizer.id),
          ),
        )
        .limit(1);

      if (!existingCertificate) {
        return NextResponse.json(
          { error: "Certificate not found." },
          { status: 404 },
        );
      }

      return NextResponse.json(
        { error: "This certificate has already been revoked." },
        { status: 409 },
      );
    }

    return NextResponse.json({
      message: "Certificate revoked successfully.",
      certificateNumber: revokedCertificate.certificateNumber,
      revokedAt: revokedCertificate.revokedAt,
    });
  } catch (error) {
    logSafeError("Certificate revocation error", error);

    return NextResponse.json(
      { error: "Unable to revoke this certificate." },
      { status: 500 },
    );
  }
}