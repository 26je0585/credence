
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";

import { db } from "@/db";
import { events, registrations } from "@/db/schema";

export const runtime = "nodejs";

const registrationSchema = z.object({
  attendeeName: z.string().trim().min(2).max(160),
  attendeeEmail: z.string().trim().email().max(255),
  participantType: z.enum(["student", "external"]),
});

type RouteContext = {
  params: Promise<{ slug: string }>;
};

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    code?: unknown;
    message?: unknown;
    cause?: {
      code?: unknown;
      message?: unknown;
    };
  };

  return (
    candidate.code === "23505" ||
    candidate.cause?.code === "23505" ||
    String(candidate.message ?? "").includes(
      "registrations_event_email_unique"
    ) ||
    String(candidate.cause?.message ?? "").includes(
      "registrations_event_email_unique"
    )
  );
}

export async function POST(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { slug } = await context.params;

    const body: unknown = await request.json();
    const parsed = registrationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please enter valid registration details." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const normalizedEmail = data.attendeeEmail.toLowerCase();

    // Find the published event.
    const [event] = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.slug, slug),
          eq(events.status, "published")
        )
      )
      .limit(1);

    if (!event) {
      return NextResponse.json(
        { error: "This event is not available for registration." },
        { status: 404 }
      );
    }

    // Check whether registration is still open.
    const now = new Date();

    if (
      event.registrationDeadline <= now ||
      event.startsAt <= now
    ) {
      return NextResponse.json(
        { error: "Registration for this event is closed." },
        { status: 400 }
      );
    }

    // Prevent the same email from registering twice.
    const [existingRegistration] = await db
      .select({ id: registrations.id })
      .from(registrations)
      .where(
        and(
          eq(registrations.eventId, event.id),
          eq(registrations.attendeeEmail, normalizedEmail)
        )
      )
      .limit(1);

    if (existingRegistration) {
      return NextResponse.json(
        {
          error: "This email is already registered for this event.",
        },
        { status: 409 }
      );
    }

    // Generate a unique ticket code.
    const ticketCode = randomBytes(16).toString("hex");

    // Save the registration in the database first.
    const [createdRegistration] = await db
      .insert(registrations)
      .values({
        eventId: event.id,
        attendeeName: data.attendeeName,
        attendeeEmail: normalizedEmail,
        participantType: data.participantType,
        ticketCode,
      })
      .returning({
        attendeeName: registrations.attendeeName,
        ticketCode: registrations.ticketCode,
      });

    // Send the confirmation email using Google Apps Script.
    // Email failure does not cancel the saved registration.
    let emailSent = false;

    const webhookUrl = process.env.CREDENCE_EMAIL_WEBHOOK_URL;
    const sharedSecret = process.env.CREDENCE_EMAIL_SHARED_SECRET;

    if (webhookUrl && sharedSecret) {
      try {
        // Create the ticket QR image.
        const qrBuffer = await QRCode.toBuffer(ticketCode, {
          type: "png",
          width: 280,
          margin: 2,
          errorCorrectionLevel: "H",
        });

        // Format the event date and time.
        const eventDate = new Intl.DateTimeFormat("en-IN", {
          dateStyle: "long",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        }).format(event.startsAt);

        // Send registration details and QR image to Apps Script.
        const emailResponse = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          redirect: "follow",
          cache: "no-store",
          body: JSON.stringify({
            secret: sharedSecret,
            to: normalizedEmail,
            attendeeName: createdRegistration.attendeeName,
            eventTitle: event.title,
            eventDate,
            venue: event.venue ?? "To be announced",
            ticketCode,
            qrBase64: qrBuffer.toString("base64"),
          }),
        });

        // Check the JSON response from Apps Script.
        const responseText = await emailResponse.text();
        let serviceSucceeded = false;

        try {
          const result: unknown = JSON.parse(responseText);

          if (
            typeof result === "object" &&
            result !== null &&
            "success" in result
          ) {
            serviceSucceeded = result.success === true;
          }
        } catch {
          serviceSucceeded = false;
        }

        emailSent = emailResponse.ok && serviceSucceeded;

        if (!emailSent) {
          console.error(
            "Confirmation email service reported a failure.",
            emailResponse.status
          );
        }
      } catch (emailError) {
        console.error("Confirmation email request failed:", emailError);
      }
    } else {
      console.error(
        "Credence email service environment variables are missing."
      );
    }

    // Return the successful registration result.
    return NextResponse.json(
      {
        message: "Registration successful.",
        emailSent,
        registration: createdRegistration,
      },
      { status: 201 }
    );
  } catch (error) {
    // Handle duplicate registrations, including database-level conflicts.
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        {
          error: "This email is already registered for this event.",
        },
        { status: 409 }
      );
    }

    console.error("Public registration error:", error);

    return NextResponse.json(
      { error: "Unable to complete registration." },
      { status: 500 }
    );
  }
}
