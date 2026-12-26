import { redirect } from "next/navigation";
import Link from "next/link";

import { getCurrentAdmin } from "@/lib/admin-auth";
import AdminLoginForm from "./admin-login-form";

export const metadata = {
  title: "Administrator sign in | Credence",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  const administrator = await getCurrentAdmin();
  if (administrator) redirect("/admin");

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8fafc] px-4 py-12 text-slate-900">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-xl shadow-slate-200/60 sm:p-10">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-slate-950 text-xl font-black text-white">
          C
        </div>
        <p className="mt-8 text-xs font-bold tracking-[0.22em] text-violet-700">
          CREDENCE · PRIVATE ACCESS
        </p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Administrator sign in</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          This sign-in is reserved for the one Credence administrator. There is no public administrator registration.
        </p>
        <AdminLoginForm />
        <Link href="/" className="mt-7 block text-center text-sm font-medium text-slate-500 transition hover:text-blue-700">
          Back to Credence
        </Link>
      </div>
    </main>
  );
}
