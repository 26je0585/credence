
"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  onCodeDetected: (code: string) => void;
  onClose: () => void;
};

type ScannerControls = {
  stop: () => void;
};

export default function QrScanner({
  onCodeDetected,
  onClose,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeDetectedRef = useRef(onCodeDetected);

  const [starting, setStarting] = useState(true);
  const [cameraError, setCameraError] = useState("");

  useEffect(() => {
    onCodeDetectedRef.current = onCodeDetected;
  }, [onCodeDetected]);

  useEffect(() => {
    let cancelled = false;
    let hasDetectedCode = false;
    let controls: ScannerControls | null = null;

    async function startScanner() {
      try {
        // Load the scanner only in the browser.
        const { BrowserQRCodeReader } = await import("@zxing/browser");

        const videoElement = videoRef.current;

        if (!videoElement) {
          throw new Error("Camera preview is not available.");
        }

        const reader = new BrowserQRCodeReader();

        const startedControls = await reader.decodeFromVideoDevice(
          undefined,
          videoElement,
          (result) => {
            if (!result || cancelled || hasDetectedCode) {
              return;
            }

            const code = result.getText().trim();

            if (code) {
              hasDetectedCode = true;
              onCodeDetectedRef.current(code);
            }
          }
        );

        if (cancelled) {
          startedControls.stop();
        } else {
          controls = startedControls;
        }
      } catch (error) {
        if (!cancelled) {
          setCameraError(
            error instanceof Error
              ? error.message
              : "Unable to start the camera. Check camera permission."
          );
        }
      } finally {
        if (!cancelled) {
          setStarting(false);
        }
      }
    }

    void startScanner();

    // Stop the camera when this component closes or unmounts.
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, []);

  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h5 className="font-bold text-slate-900">
            Camera QR scanner
          </h5>

          <p className="mt-1 text-sm text-slate-500">
            Point the camera at the participant ticket QR code.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
        >
          Stop camera
        </button>
      </div>

      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className="mt-4 aspect-video w-full rounded-xl bg-slate-950 object-cover"
      />

      {starting && (
        <p className="mt-3 text-sm text-slate-500">
          Starting camera. Please allow camera permission in your browser.
        </p>
      )}

      {cameraError && (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {cameraError}
        </p>
      )}
    </div>
  );
}
