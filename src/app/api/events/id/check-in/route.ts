
import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "The old check-in endpoint is disabled. Use the secure ticket preview and confirmation process.",
    },
    { status: 410 },
  );
}
