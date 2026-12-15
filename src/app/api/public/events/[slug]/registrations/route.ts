
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { Resend } from "resend";

import { db } from "@/db";
import { events, registrations } from "@/db/schema";

const registrationSchema = z.object({
  attendeeName: z.string().trim().min(2).max(160),
  attendeeEmail: z.string().trim().email().max(255),
  participantType: z.enum(["student", "external"]),
});

type RouteContext = {
  params: Promise<{ slug: string }>;
};

function isUniqueViolation(error: unknown) {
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

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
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
        { error: "This email is already registered for this event." },
        { status: 409 }
      );
    }

    const ticketCode = randomBytes(16).toString("hex");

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

    // Email delivery happens AFTER the registration is saved.
    // An email failure must not cancel a successful registration.
    let emailSent = false;

    if (process.env.RESEND_API_KEY) {
      try {
        const resend = new Resend(process.env.RESEND_API_KEY);

        const qrBuffer = await QRCode.toBuffer(ticketCode, {
          type: "png",
          width: 280,
          margin: 2,
          errorCorrectionLevel: "H",
        });

        const safeName = escapeHtml(data.attendeeName);
        const safeTitle = escapeHtml(event.title);
        const safeVenue = escapeHtml(
          event.venue ?? "To be announced"
        );

        const eventDate = new Intl.DateTimeFormat("en-IN", {
          dateStyle: "long",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        }).format(event.startsAt);

        const { data: emailData, error: emailError } =
          await resend.emails.send({
            from: "Credence <onboarding@resend.dev>",
            to: [normalizedEmail],
            subject: `Registration confirmed: ${event.title}`,
            html: `
              <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#172033;">
                <h1 style="color:#2563eb;">Registration confirmed!</h1>
                <p>Hello ${safeName},</p>
                <p>Your registration for <strong>${safeTitle}</strong> was successful.</p>

                <h2>Event details</h2>
                <p><strong>Date:</strong> ${eventDate}</p>
                <p><strong>Venue:</strong> ${safeVenue}</p>

                <h2>Your entry ticket</h2>
                <p>Please keep this QR code ready when attending the event.</p>
                <div style="text-align:center;margin:24px 0;">
                  <img
                    src="cid:credence-ticket-qr"
                    alt="Your Credence event ticket QR code"
                    width="280"
                    height="280"
                  />
                </div>

                <p><strong>Ticket code:</strong></p>
                <p style="font-family:monospace;word-break:break-all;">
                  ${ticketCode}
                </p>

                <p>Keep this email safe. We look forward to seeing you!</p>
                <p>— Team Credence</p>
              </div>
            `,
            attachments: [
              {
                filename: "credence-ticket.png",
                content: qrBuffer.toString("base64"),
                contentId: "credence-ticket-qr",
                contentType: "image/png",
              },
            ],
          });

        if (emailError) {
          console.error("Confirmation email failed:", emailError);
        } else {
          emailSent = Boolean(emailData?.id);
        }
      } catch (emailError) {
        console.error("Confirmation email error:", emailError);
      }
    } else {
      console.error("RESEND_API_KEY is not configured.");
    }

    return NextResponse.json(
      {
        message: "Registration successful.",
        emailSent,
        registration: createdRegistration,
      },
      { status: 201 }
    );
  } catch (error) {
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
