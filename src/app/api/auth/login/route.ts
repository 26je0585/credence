
import { NextRequest, NextResponse } from "next/server";
import { compare } from "bcryptjs";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizers } from "@/db/schema";

// Validate login information
const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1),
});

export async function POST(request: NextRequest) {
  // Read the JSON sent by the frontend
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { message: "Invalid JSON request" },
      { status: 400 }
    );
  }

  // Validate the submitted information
  const validation = loginSchema.safeParse(body);

  if (!validation.success) {
    return NextResponse.json(
      {
        message: "Invalid login details",
        errors: validation.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { email, password } = validation.data;
  const normalizedEmail = email.toLowerCase();

  try {
    // Find the organizer using their email
    const result = await db
      .select()
      .from(organizers)
      .where(eq(organizers.email, normalizedEmail))
      .limit(1);

    const organizer = result[0];

    // Use a generic message for invalid credentials
    if (!organizer) {
      return NextResponse.json(
        { message: "Invalid email or password" },
        { status: 401 }
      );
    }

    // Compare the submitted password with its stored hash
    const passwordMatches = await compare(
      password,
      organizer.passwordHash
    );

    if (!passwordMatches) {
      return NextResponse.json(
        { message: "Invalid email or password" },
        { status: 401 }
      );
    }

    // Return organizer details without exposing the password hash
    return NextResponse.json({
      message: "Credentials verified successfully",
      organizer: {
        id: organizer.id,
        name: organizer.name,
        email: organizer.email,
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return NextResponse.json(
      { message: "Login failed. Please try again." },
      { status: 500 }
    );
  }
}
