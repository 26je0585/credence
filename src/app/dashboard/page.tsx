import { redirect } from "next/navigation";
import { getCurrentOrganizer } from "@/lib/auth";

export default async function DashboardPage() {
  const organizer = await getCurrentOrganizer();

  // Visitors without a valid session cannot access this page.
  if (!organizer) {
    redirect("/");
  }

  return (
    <main className="min-h-screen p-8">
      <h1 className="text-3xl font-bold">
        Organizer Dashboard
      </h1>

      <p className="mt-4">
        Welcome, {organizer.name}!
      </p>

      <p className="mt-2">
        You are successfully logged in.
      </p>
    </main>
  );
}