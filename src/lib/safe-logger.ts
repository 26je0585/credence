import { randomUUID } from "node:crypto";

const SAFE_ERROR_NAMES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "URIError",
  "EvalError",
  "AggregateError",
  "AbortError",
  "TimeoutError",
]);

export type SafeErrorLogEntry = {
  context: string;
  correlationId: string;
  errorType: string;
};

export function createSafeErrorLogEntry(
  context: string,
  error: unknown,
  correlationId: string = randomUUID(),
): SafeErrorLogEntry {
  const safeContext = context
    .replace(/[^A-Za-z0-9 _.-]/g, "")
    .slice(0, 80) || "Server operation";
  const errorName = error instanceof Error ? error.name : "UnknownError";
  const errorType = SAFE_ERROR_NAMES.has(errorName) ? errorName : "Error";

  return { context: safeContext, correlationId, errorType };
}

/** Never pass the original exception, message, stack, query or request data to a logger. */
export function logSafeError(context: string, error: unknown): string {
  const entry = createSafeErrorLogEntry(context, error);
  console.error("Credence server operation failed", entry);
  return entry.correlationId;
}
