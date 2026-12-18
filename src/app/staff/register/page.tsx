
"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

function StaffRegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const token = searchParams.get("token") || "";

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState<
    "create" | "existing" | null
  >(null);

  const loading = busyAction !== null;

  const inputClass =
    "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 caret-violet-700 placeholder:text-slate-400 outline-none [color-scheme:light] focus:border-violet-500 focus:ring-2 focus:ring-violet-100";

  // Existing staff member: accept the invitation without
  // creating another account or changing the password.
  async function handleExistingAccount() {
    setError("");

    if (!token) {
      setError("The invitation link is missing or invalid.");
      return;
    }

    setBusyAction("existing");

    try {
      const response = await fetch(
        "/api/staff/invitations/accept",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ token }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        setError(
          data.error ||
            "Unable to accept this invitation.",
        );
        return;
      }

      router.replace("/staff/login");
      router.refresh();
    } catch {
      setError("Unable to connect to the server.");
    } finally {
      setBusyAction(null);
    }
  }

  // New staff member: create the account and assign the event.
  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    setError("");

    if (!token) {
      setError("The invitation link is missing or invalid.");
      return;
    }

    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    if (password.length < 8) {
      setError(
        "Your password must contain at least 8 characters.",
      );
      return;
    }

    setBusyAction("create");

    try {
      const response = await fetch(
        "/api/staff/invitations/accept",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            token,
            name,
            password,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        setError(
          data.error ||
            "Unable to create your account.",
        );
        return;
      }

      router.replace("/staff/login");
      router.refresh();
    } catch {
      setError("Unable to connect to the server.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <Link
          href="/"
          className="text-2xl font-bold tracking-tight text-slate-950"
        >
          Credence<span className="text-blue-600">.</span>
        </Link>

        <p className="mt-8 text-sm font-bold tracking-widest text-violet-600">
          EVENT STAFF
        </p>

        <h1 className="mt-3 text-3xl font-bold text-slate-900">
          Accept staff invitation
        </h1>

        <p className="mt-2 text-sm text-slate-600">
          Use your existing account or create a new staff
          account if this is your first invitation.
        </p>

        {error && (
          <p
            role="alert"
            className="mt-6 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        {/* EXISTING STAFF ACCOUNT */}
        <div className="mt-8 rounded-xl border border-violet-200 bg-violet-50 p-4">
          <h2 className="font-semibold text-violet-950">
            Already have a staff account?
          </h2>

          <p className="mt-2 text-sm text-violet-900">
            You do not need to register again. Accept this
            invitation and sign in using your existing
            email and password.
          </p>

          <button
            type="button"
            onClick={handleExistingAccount}
            disabled={loading || !token}
            className="mt-4 w-full rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyAction === "existing"
              ? "Accepting invitation..."
              : "Accept with existing account"}
          </button>
        </div>

        {/* NEW STAFF ACCOUNT */}
        <div className="mt-8 border-t border-slate-200 pt-6">
          <h2 className="text-lg font-bold text-slate-900">
            New staff member?
          </h2>

          <p className="mt-1 text-sm text-slate-600">
            Create your staff account for your first event.
          </p>

          <form
            onSubmit={handleSubmit}
            className="mt-6 space-y-5"
          >
            <div>
              <label
                htmlFor="staff-name"
                className="mb-2 block text-sm font-medium text-slate-800"
              >
                Full name
              </label>

              <input
                id="staff-name"
                type="text"
                value={name}
                onChange={(event) =>
                  setName(event.target.value)
                }
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                placeholder="Enter your full name"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="staff-new-password"
                className="mb-2 block text-sm font-medium text-slate-800"
              >
                Create password
              </label>

              <input
                id="staff-new-password"
                type="password"
                value={password}
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="staff-confirm-password"
                className="mb-2 block text-sm font-medium text-slate-800"
              >
                Confirm password
              </label>

              <input
                id="staff-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) =>
                  setConfirmPassword(event.target.value)
                }
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Enter the password again"
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={loading || !token}
              className="w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busyAction === "create"
                ? "Creating account..."
                : "Create staff account"}
            </button>
          </form>
        </div>

       <p className="mt-6 text-center text-sm text-slate-600">
  Already have an account?{" "}
  <Link
    href="/staff/login"
    className="font-semibold text-violet-700 hover:text-violet-900"
  >
    Sign in
  </Link>
</p>
      </div>
    </main>
  );
}

export default function StaffRegisterPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <p className="text-sm font-medium text-slate-700">
            Loading staff registration...
          </p>
        </main>
      }
    >
      <StaffRegisterForm />
    </Suspense>
  );
}
