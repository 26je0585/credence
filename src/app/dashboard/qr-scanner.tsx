
"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  onCodeDetected: (code: string) => void;
  onClose: () => void;
};

type ScannerControls = {
  stop: () => void;
};

type CameraOption = {
  deviceId: string;
  label: string;
};

export default function QrScanner({
  onCodeDetected,
  onClose,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<ScannerControls | null>(null);

  const requestIdRef = useRef(0);
  const hasDetectedCodeRef = useRef(false);
  const onCodeDetectedRef = useRef(onCodeDetected);

  const [starting, setStarting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");

  useEffect(() => {
    onCodeDetectedRef.current = onCodeDetected;
  }, [onCodeDetected]);

  // Release the active scanner and camera.
  function releaseCamera() {
    const controls = controlsRef.current;
    controlsRef.current = null;

    try {
      controls?.stop();
    } catch (error) {
      console.warn("Unable to stop scanner controls:", error);
    }

    const stream = streamRef.current;
    streamRef.current = null;

    stream?.getTracks().forEach((track) => {
      track.stop();
    });

    const video = videoRef.current;

    if (video) {
      video.pause();
      video.srcObject = null;
    }
  }

  // Release the camera automatically when this component disappears.
  useEffect(() => {
    return () => {
      requestIdRef.current += 1;

      const controls = controlsRef.current;
      controlsRef.current = null;

      try {
        controls?.stop();
      } catch (error) {
        console.warn("Scanner cleanup error:", error);
      }

      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });

      streamRef.current = null;
    };
  }, []);

  function getCameraError(error: unknown): string {
    if (!(error instanceof Error)) {
      return "Unable to start the camera. Please try again.";
    }

    switch (error.name) {
      case "NotAllowedError":
        return "Camera permission was denied. Allow camera access in your browser and device settings.";

      case "NotFoundError":
        return "No compatible camera was found on this device.";

      case "NotReadableError":
        return "The camera may already be in use by another application. Close that application and retry.";

      case "OverconstrainedError":
        return "This camera does not support the requested settings. Please select another camera.";

      case "NotSupportedError":
        return "Your browser does not support this camera operation.";

      case "AbortError":
        return "The camera operation was interrupted. Please try again.";

      default:
        return error.message || "Unable to start the camera.";
    }
  }

  // Start live scanning. This function runs from a button click
  // so the browser can request camera permission from the user.
  async function startCamera(deviceId?: string) {
    const requestId = ++requestIdRef.current;

    releaseCamera();

    hasDetectedCodeRef.current = false;

    setCameraError("");
    setStarting(true);
    setIsScanning(false);

    try {
      // Camera access requires a secure browser context.
      if (!window.isSecureContext) {
        throw new Error(
          "SECURE_CONTEXT_REQUIRED"
        );
      }

      if (
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        throw new Error(
          "CAMERA_API_UNAVAILABLE"
        );
      }

      // Prefer the rear camera on phones.
      // For laptops, the browser selects an available webcam.
      const constraints: MediaStreamConstraints = {
        audio: false,
        video: deviceId
          ? {
              deviceId: { exact: deviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
      };

      let stream: MediaStream;

      try {
        stream = await navigator.mediaDevices.getUserMedia(
          constraints
        );
      } catch (error) {
        const errorName =
          error instanceof Error ? error.name : "";

        // Retry with the browser's default camera if the
        // preferred facing mode is not supported.
        if (
          !deviceId &&
          (
            errorName === "OverconstrainedError" ||
            errorName === "ConstraintNotSatisfiedError"
          )
        ) {
          stream =
            await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: true,
            });
        } else {
          throw error;
        }
      }

      // The user might have closed or restarted the scanner
      // while the browser was requesting camera permission.
      if (requestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      const videoTrack = stream.getVideoTracks()[0];

      if (!videoTrack) {
        throw new Error("No active video camera was found.");
      }

      // Discover available cameras after permission is granted.
      let cameraOptions: CameraOption[] = [];

      try {
        const devices =
          await navigator.mediaDevices.enumerateDevices();

        cameraOptions = devices
          .filter(
            (device) => device.kind === "videoinput"
          )
          .filter((device) => device.deviceId)
          .map((device, index) => ({
            deviceId: device.deviceId,
            label: device.label || `Camera ${index + 1}`,
          }));
      } catch {
        // Scanning can still continue with the active camera.
      }

      if (requestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      setCameras(cameraOptions);

      const activeDeviceId =
        videoTrack.getSettings().deviceId ||
        deviceId ||
        "";

      setSelectedCameraId(activeDeviceId);

      const videoElement = videoRef.current;

      if (!videoElement) {
        throw new Error("Camera preview is unavailable.");
      }

      // Load ZXing only after the browser camera is ready.
      const { BrowserQRCodeReader } =
        await import("@zxing/browser");

      if (requestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const reader = new BrowserQRCodeReader();

      // Decode continuously from the already-open camera stream.
      const controls = await reader.decodeFromStream(
        stream,
        videoElement,
        (result) => {
          if (
            !result ||
            requestId !== requestIdRef.current ||
            hasDetectedCodeRef.current
          ) {
            return;
          }

          const code = result.getText().trim();

          if (!code) {
            return;
          }

          // Submit only one detection per scanner session.
          hasDetectedCodeRef.current = true;

          onCodeDetectedRef.current(code);
        }
      );

      if (requestId !== requestIdRef.current) {
        controls.stop();
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      controlsRef.current = controls;
      setIsScanning(true);
    } catch (error) {
      if (requestId === requestIdRef.current) {
        releaseCamera();
        setCameraError(getCameraError(error));
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setStarting(false);
      }
    }
  }

  function stopCamera() {
    requestIdRef.current += 1;

    releaseCamera();

    setStarting(false);
    setIsScanning(false);
  }

  function closeScanner() {
    stopCamera();
    onClose();
  }

  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h5 className="font-bold text-slate-900">
            Credence Live QR Scanner
          </h5>

          <p className="mt-1 text-sm text-slate-500">
            Point your camera at the participant QR ticket.
          </p>
        </div>

        <button
          type="button"
          onClick={closeScanner}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
        >
          Close scanner
        </button>
      </div>

      {/* Live camera preview */}
      <div className="relative mt-5 overflow-hidden rounded-xl bg-slate-950">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="aspect-video w-full object-cover"
        />

        {!isScanning && !starting && (
          <div className="absolute inset-0 flex items-center justify-center">
            <p className="px-5 text-center text-sm text-white">
              Start the camera to begin live QR scanning.
            </p>
          </div>
        )}

        {isScanning && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-44 w-44 rounded-2xl border-2 border-emerald-400 shadow-lg sm:h-56 sm:w-56" />
          </div>
        )}
      </div>

      {starting && (
        <p
          role="status"
          className="mt-3 text-sm text-violet-700"
        >
          Requesting camera access and starting scanner...
        </p>
      )}

      {isScanning && (
        <p
          role="status"
          className="mt-3 text-sm font-medium text-emerald-700"
        >
          Camera is active. Point it at a participant QR ticket.
        </p>
      )}

      {cameraError && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {cameraError}

          {!window.isSecureContext && (
            <p className="mt-2 font-medium">
              Open Credence using a trusted HTTPS address
              to use the camera on your phone.
            </p>
          )}
        </div>
      )}

      {/* Camera selection */}
      {cameras.length > 1 && selectedCameraId && (
        <div className="mt-4">
          <label
            htmlFor="credence-camera-select"
            className="mb-2 block text-sm font-semibold text-slate-700"
          >
            Select camera
          </label>

          <select
            id="credence-camera-select"
            value={selectedCameraId}
            onChange={(event) => {
              void startCamera(event.target.value);
            }}
            disabled={starting}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm text-slate-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 disabled:opacity-50"
          >
            {cameras.map((camera) => (
              <option
                key={camera.deviceId}
                value={camera.deviceId}
              >
                {camera.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Camera controls */}
      <div className="mt-4 flex flex-wrap gap-3">
        {!isScanning && (
          <button
            type="button"
            onClick={() => void startCamera()}
            disabled={starting}
            className="flex-1 rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {starting ? "Starting camera..." : "Start live scanner"}
          </button>
        )}

        {isScanning && (
          <button
            type="button"
            onClick={stopCamera}
            className="flex-1 rounded-lg border border-red-200 bg-red-50 px-5 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-100"
          >
            Stop camera
          </button>
        )}
      </div>

      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Camera permission is required. Keep the QR ticket
        clearly visible inside the camera frame.
      </p>
    </div>
  );
}
