
import Link from "next/link";

const features = [
  {
    number: "01",
    icon: "REG",
    title: "Simple Registration",
    description:
      "One public event link lets students and external participants register easily and receive their entry tickets by email.",
    label: "STUDENT + EXTERNAL",
  },
  {
    number: "02",
    icon: "QR",
    title: "Secure QR Check-In",
    description:
      "Every participant receives a unique ticket. Authorized event staff scan and verify tickets before confirming attendance.",
    label: "STAFF VERIFIED",
  },
  {
    number: "03",
    icon: "LIVE",
    title: "Live Attendance Tracking",
    description:
      "Organizers can monitor registrations, checked-in participants, pending arrivals and participant categories from the dashboard.",
    label: "REAL-TIME UPDATES",
  },
  {
    number: "04",
    icon: "PDF",
    title: "PDF Certificates",
    description:
      "Generate certificates for eligible participants after an event closes and deliver their PDF certificates through email.",
    label: "EMAIL DELIVERY",
  },
];

const steps = [
  {
    number: "01",
    title: "Create and publish an event",
    description:
      "Organizers create events, configure registration dates and share a public registration link.",
  },
  {
    number: "02",
    title: "Register and check in",
    description:
      "Participants register and receive QR tickets. Authorized staff verify tickets and confirm attendance at the venue.",
  },
  {
    number: "03",
    title: "Track attendance and issue certificates",
    description:
      "Organizers monitor participant attendance. After closing the event, certificates can be generated and emailed to eligible attendees.",
  },
];

const workflow = [
  {
    number: "01",
    title: "Participant Registration",
    description: "Public event registration and QR ticket delivery",
    tag: "REGISTRATION",
  },
  {
    number: "02",
    title: "Staff QR Verification",
    description: "Secure ticket scanning and attendance confirmation",
    tag: "CHECK-IN",
  },
  {
    number: "03",
    title: "Attendance Dashboard",
    description: "Participant details and continuously refreshed statistics",
    tag: "LIVE TRACKING",
  },
  {
    number: "04",
    title: "Certificate Generation",
    description: "PDF certificates for eligible participants by email",
    tag: "CERTIFICATES",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-[#f8fafc] text-slate-900">
      {/* Navigation */}
      <header className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-5">
          <Link href="/" className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-slate-950 text-xl font-bold text-white">
              C
            </div>

            <span className="text-xl font-bold tracking-tight">
              Credence<span className="text-blue-600">.</span>
            </span>
          </Link>

          <div className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="hover:text-blue-600">
              Features
            </a>

            <a href="#how-it-works" className="hover:text-blue-600">
              How it works
            </a>

            <a href="#about" className="hover:text-blue-600">
              About
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            <Link
              href="/staff/login"
              className="rounded-xl bg-violet-50 px-3 py-3 text-sm font-semibold text-violet-700 transition hover:bg-violet-100 sm:px-4"
            >
              Staff sign in
            </Link>

            <Link
              href="/login"
              className="rounded-xl bg-violet-50 px-3 py-3 text-sm font-semibold text-violet-700 transition hover:bg-violet-100 sm:px-4"
            >
              Organizer sign in
            </Link>

            <Link
              href="/register"
              className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 sm:px-5"
            >
              Create account
            </Link>
          </div>
        </nav>
      </header>

      {/* Hero section */}
      <section className="relative">
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-6 py-20 lg:grid-cols-2 lg:py-28">
          <div>
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">
              <span className="size-2 rounded-full bg-blue-600" />
              EVENT MANAGEMENT, REIMAGINED
            </div>

            <h1 className="max-w-2xl text-5xl font-bold leading-tight tracking-tight sm:text-6xl">
              Every event deserves
              <span className="text-blue-600"> a trusted </span>
              experience.
            </h1>

            <p className="mt-7 max-w-xl text-lg leading-8 text-slate-600">
              From the first registration to attendance tracking and
              the final certificate, Credence brings event management,
              secure QR check-in and participant management together
              in one platform.
            </p>

            <div className="mt-9 flex flex-wrap gap-4">
              <Link
                href="/register"
                className="rounded-xl bg-blue-600 px-7 py-4 font-semibold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700"
              >
                Get started →
              </Link>

              <Link
                href="/login"
                className="rounded-xl border border-violet-200 bg-violet-50 px-7 py-4 font-semibold text-violet-700 transition hover:bg-violet-100"
              >
                Organizer sign in
              </Link>

              <Link
                href="/staff/login"
                className="rounded-xl border border-violet-200 bg-violet-50 px-7 py-4 font-semibold text-violet-700 transition hover:bg-violet-100"
              >
                Staff sign in
              </Link>
            </div>

            <p className="mt-7 text-sm text-slate-500">
              Built for college events, workshops, and fests.
            </p>
          </div>

          {/* Credence workflow preview */}
          <div className="relative">
            <div className="absolute -inset-8 rounded-full bg-blue-200/30 blur-3xl" />

            <div className="relative rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl shadow-slate-200/70 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium tracking-wider text-blue-600">
                    CREDENCE WORKSPACE
                  </p>

                  <h2 className="mt-2 text-2xl font-bold text-slate-900">
                    One connected workflow.
                  </h2>
                </div>

                <span className="rounded-full bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                  END-TO-END
                </span>
              </div>

              <p className="mt-3 text-sm leading-6 text-slate-500">
                Manage every stage of an event from registration
                to participant recognition.
              </p>

              <div className="mt-7 space-y-3">
                {workflow.map((item) => (
                  <div
                    key={item.number}
                    className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 transition hover:border-blue-200 hover:bg-blue-50/50"
                  >
                    <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-950 text-sm font-bold text-white">
                      {item.number}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold text-slate-900">
                        {item.title}
                      </h3>

                      <p className="mt-1 text-xs leading-5 text-slate-500 sm:text-sm">
                        {item.description}
                      </p>
                    </div>

                    <span className="hidden rounded-full bg-white px-3 py-2 text-[10px] font-bold tracking-wider text-blue-700 sm:inline-block">
                      {item.tag}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-6 rounded-2xl border border-blue-100 bg-blue-50 p-5">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-xl bg-blue-600 text-lg font-bold text-white">
                    C
                  </div>

                  <div>
                    <p className="font-bold text-slate-900">
                      Everything in one place
                    </p>

                    <p className="mt-1 text-xs text-slate-600">
                      Organizer, staff and participant workflows.
                    </p>
                  </div>
                </div>
              </div>

              <p className="mt-4 text-center text-xs text-slate-400">
                An overview of Credence platform capabilities
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section
        id="features"
        className="border-y border-slate-200 bg-white py-24"
      >
        <div className="mx-auto max-w-7xl px-6">
          <div className="max-w-2xl">
            <p className="text-sm font-bold tracking-widest text-blue-600">
              WHAT CREDENCE OFFERS
            </p>

            <h2 className="mt-4 text-4xl font-bold tracking-tight">
              Everything your event needs.
            </h2>

            <p className="mt-5 leading-7 text-slate-600">
              A connected platform that simplifies event registration,
              attendance management and certificate distribution.
            </p>
          </div>

          <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((feature) => (
              <article
                key={feature.number}
                className="rounded-2xl border border-slate-200 bg-[#f8fafc] p-6 transition hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg"
              >
                <div className="grid size-12 place-items-center rounded-xl bg-blue-100 text-xs font-bold text-blue-700">
                  {feature.icon}
                </div>

                <p className="mt-7 text-xs font-bold tracking-wider text-blue-600">
                  {feature.label}
                </p>

                <h3 className="mt-3 text-xl font-bold">
                  {feature.title}
                </h3>

                <p className="mt-3 text-sm leading-7 text-slate-600">
                  {feature.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="py-24">
        <div className="mx-auto max-w-7xl px-6">
          <div className="text-center">
            <p className="text-sm font-bold tracking-widest text-blue-600">
              THE PROCESS
            </p>

            <h2 className="mt-4 text-4xl font-bold tracking-tight">
              From registration to recognition.
            </h2>

            <p className="mx-auto mt-5 max-w-2xl leading-7 text-slate-600">
              Three simple stages connect event organizers,
              participants and event staff.
            </p>
          </div>

          <div className="mt-14 grid gap-8 md:grid-cols-3">
            {steps.map((step) => (
              <div
                key={step.number}
                className="rounded-2xl border border-slate-200 bg-white p-8 transition hover:border-blue-200 hover:shadow-lg"
              >
                <p className="text-4xl font-bold text-blue-200">
                  {step.number}
                </p>

                <h3 className="mt-6 text-xl font-bold">
                  {step.title}
                </h3>

                <p className="mt-3 leading-7 text-slate-600">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* About / Closing section */}
      <section id="about" className="bg-slate-950 px-6 py-20 text-white">
        <div className="mx-auto max-w-5xl text-center">
          <p className="text-sm font-bold tracking-widest text-blue-400">
            CREDENCE
          </p>

          <h2 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
            Trust, from the first scan to the final certificate.
          </h2>

          <p className="mx-auto mt-6 max-w-2xl leading-8 text-slate-300">
            Making college events easier to organize, smoother
            to attend and simpler to manage.
          </p>

          <Link
            href="/register"
            className="mt-9 inline-flex rounded-xl bg-blue-600 px-7 py-4 font-semibold text-white transition hover:bg-blue-700"
          >
            Get started →
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800 bg-slate-950 px-6 py-7 text-center text-sm text-slate-400">
        © 2026 Credence. Event Check-In & Certificate Management Platform.
      </footer>
    </main>
  );
}
