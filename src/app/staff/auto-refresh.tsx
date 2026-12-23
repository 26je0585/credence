"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Refreshes server-rendered staff assignment state without reloading the page. */
export default function StaffAutoRefresh() {
  const router = useRouter();

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    };

    const interval = window.setInterval(refresh, 15000);

    // Recheck assignments as soon as the staff member returns to this tab.
    document.addEventListener("visibilitychange", refresh);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  return null;
}
