import { logSafeError } from "@/lib/safe-logger";
import { NextResponse } from "next/server";
import { getCurrentOrganizer } from "@/lib/auth";

export async function GET() {
  try {
    const organizer = await getCurrentOrganizer();

    if (!organizer) {
      return NextResponse.json(
        { message: "Not authenticated" },
        { status: 401 }
      );
    }

    return NextResponse.json({
      message: "Authenticated",
      organizer,
    });
  } catch (error) {
    logSafeError("Session check error", error);

    return NextResponse.json(
      { message: "Could not verify session" },
      { status: 500 }
    );
  }
}