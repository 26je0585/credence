"use client";

import { useEffect, useRef } from "react";

type RefreshCallback = () => void | Promise<void>;

export function useAutoRefresh(
  refresh: RefreshCallback,
  intervalMs = 15_000,
  enabled = true,
) {
  const refreshRef = useRef<RefreshCallback>(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;

    let requestRunning = false;

    async function runRefresh() {
      if (
        document.visibilityState !== "visible" ||
        requestRunning
      ) {
        return;
      }

      requestRunning = true;

      try {
        await refreshRef.current();
      } finally {
        requestRunning = false;
      }
    }

    const interval = window.setInterval(() => {
      void runRefresh();
    }, intervalMs);

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void runRefresh();
      }
    }

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );

    return () => {
      window.clearInterval(interval);

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );
    };
  }, [enabled, intervalMs]);
}