
import { redirect } from "next/navigation";
import { getCurrentOrganizer } from "@/lib/auth";
import LogoutButton from "./logout-button";

export default async function DashboardPage() {
  const organizer = await getCurrentOrganizer();

  if (!organizer) {
    redirect("/login");
  }

  return (
    <main className="flex min-h-screen items-start justify-center bg-slate-100 p-6">
      <div className="w-full max-w-3xl rounded-2xl bg-white p-8 shadow-lg">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-3xl font-bold text-slate-900">
            Organizer Dashboard
          </h1>

          <LogoutButton />
        </div>

        <div className="mt-8 rounded-xl bg-blue-50 p-6">
          <h2 className="text-xl font-semibold text-slate-900">
            Welcome, {organizer.name}!
          </h2>

          <p className="mt-3 text-slate-600">
            You are successfully logged in.
          </p>
        </div>
      </div>
    </main>
  );
}
