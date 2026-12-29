"use client";

import { useCallback, useEffect, useRef, useState, type SubmitEvent } from "react";
import EventParticipantsPanel from "./event-participants-panel";

type EventStatus = "draft" | "published" | "closed";
type EventAction = "publish" | "close" | "delete";

type CredenceEvent = {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  venue: string | null;
  startsAt: string | null;
  endsAt: string | null;
  registrationDeadline: string | null;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
};

type EventFormValues = {
  title: string;
  description: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  registrationDeadline: string;
};

type ApiResponse = {
  error?: string;
  message?: string;
  events?: CredenceEvent[];
  event?: CredenceEvent;
  eventId?: string;
};

type PendingConfirmation = {
  event: CredenceEvent;
  action: "close" | "delete";
};

const EMPTY_FORM: EventFormValues = {
  title: "",
  description: "",
  venue: "",
  startsAt: "",
  endsAt: "",
  registrationDeadline: "",
};

function toLocalDateTime(value: string | null) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const localDate = new Date(
    date.getTime() - date.getTimezoneOffset() * 60000
  );

  return localDate.toISOString().slice(0, 16);
}

function getNextMinuteLocal() {
  const date = new Date();

  date.setSeconds(0, 0);
  date.setMinutes(date.getMinutes() + 1);

  return toLocalDateTime(date.toISOString());
}

function addMinutes(value: string, minutes: number) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  date.setMinutes(date.getMinutes() + minutes);

  return toLocalDateTime(date.toISOString());
}

function toApiDate(value: string) {
  if (!value) return null;

  return new Date(value).toISOString();
}

function validateFormDates(
  values: EventFormValues,
  minimumDateTime: string,
  minimumStartDateTime: string
) {
  if (
    !values.startsAt ||
    !values.endsAt ||
    !values.registrationDeadline
  ) {
    return "Event start, event end, and registration deadline are all required.";
  }

  const minimum = new Date(minimumDateTime).getTime();
  const minimumStart = new Date(minimumStartDateTime).getTime();

  const start = new Date(values.startsAt).getTime();
  const end = new Date(values.endsAt).getTime();
  const deadline = new Date(
    values.registrationDeadline
  ).getTime();

  if (start < minimumStart) {
    return "Event start must be in the future.";
  }

  if (end <= start) {
    return "Event end must be after the event start.";
  }

  if (deadline < minimum || deadline >= start) {
    return "Registration deadline must be in the future and before the event starts.";
  }

  return "";
}

function adjustDatesAfterStartChange(
  current: EventFormValues,
  newStart: string,
  minimumDateTime: string,
  minimumStartDateTime: string
): EventFormValues {
  const startTime = newStart
    ? new Date(newStart).getTime()
    : null;

  const minimumTime = new Date(minimumDateTime).getTime();
  const minimumStart = new Date(minimumStartDateTime).getTime();

  const endTime = current.endsAt
    ? new Date(current.endsAt).getTime()
    : null;

  const deadlineTime = current.registrationDeadline
    ? new Date(current.registrationDeadline).getTime()
    : null;

  const invalidStart =
    startTime !== null && startTime < minimumStart;

  const invalidEnd =
    endTime !== null &&
    (
      endTime < minimumTime ||
      (startTime !== null && endTime <= startTime)
    );

  const invalidDeadline =
    deadlineTime !== null &&
    (
      deadlineTime < minimumTime ||
      (startTime !== null && deadlineTime >= startTime)
    );

  return {
    ...current,
    startsAt: invalidStart ? "" : newStart,
    endsAt: invalidEnd ? "" : current.endsAt,
    registrationDeadline: invalidDeadline
      ? ""
      : current.registrationDeadline,
  };
}

function clearExpiredDates(
  current: EventFormValues,
  minimumDateTime: string,
  minimumStartDateTime: string
) {
  return adjustDatesAfterStartChange(
    current,
    current.startsAt,
    minimumDateTime,
    minimumStartDateTime
  );
}

function formatDate(value: string | null) {
  if (!value) return "Not set";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Invalid date";

  return date.toLocaleString();
}

function statusStyle(status: EventStatus) {
  switch (status) {
    case "draft":
      return "bg-amber-50 text-amber-700";
    case "published":
      return "bg-emerald-50 text-emerald-700";
    case "closed":
      return "bg-slate-100 text-slate-600";
  }
}

function DateTimeField({
  id,
  label,
  value,
  min,
  max,
  onChange,
  onInvalidValue,
}: {
  id: string;
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
  onInvalidValue?: (message: string) => void;
}) {
  function handleChange(nextValue: string) {
    if (nextValue && min) {
      if (
        new Date(nextValue).getTime() <
        new Date(min).getTime()
      ) {
        onChange("");
        onInvalidValue?.("Please choose a later date and time.");
        return;
      }
    }

    if (nextValue && max) {
      if (
        new Date(nextValue).getTime() >
        new Date(max).getTime()
      ) {
        onChange("");
        onInvalidValue?.("Please choose an earlier date and time.");
        return;
      }
    }

    onInvalidValue?.("");
    onChange(nextValue);
  }

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium text-slate-700"
      >
        {label} *
      </label>

      <input
        id={id}
        type="datetime-local"
        value={value}
        min={min || undefined}
        max={max || undefined}
        step={60}
        required
        onChange={(event) => handleChange(event.target.value)}
        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function EventFormFields({
  prefix,
  values,
  update,
  updateStart,
  minimumDateTime,
  minimumStartDateTime,
  onInvalidValue,
}: {
  prefix: string;
  values: EventFormValues;
  update: (field: keyof EventFormValues, value: string) => void;
  updateStart: (value: string) => void;
  minimumDateTime: string;
  minimumStartDateTime: string;
  onInvalidValue: (message: string) => void;
}) {
  return (
    <>
      <div>
        <label
          htmlFor={`${prefix}-title`}
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Event title *
        </label>

        <input
          id={`${prefix}-title`}
          value={values.title}
          onChange={(event) => update("title", event.target.value)}
          required
          minLength={3}
          maxLength={180}
          placeholder="Example: College Tech Fest"
          className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
      </div>

      <div>
        <label
          htmlFor={`${prefix}-description`}
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Description
        </label>

        <textarea
          id={`${prefix}-description`}
          value={values.description}
          onChange={(event) =>
            update("description", event.target.value)
          }
          maxLength={5000}
          rows={3}
          placeholder="Tell participants about your event..."
          className="w-full resize-y rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
      </div>

      <div>
        <label
          htmlFor={`${prefix}-venue`}
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Venue
        </label>

        <input
          id={`${prefix}-venue`}
          value={values.venue}
          onChange={(event) => update("venue", event.target.value)}
          required
          maxLength={255}
          placeholder="Example: Main Auditorium"
          className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
      </div>

      <DateTimeField
        id={`${prefix}-start`}
        label="Event start"
        value={values.startsAt}
        min={minimumStartDateTime}
        onChange={updateStart}
        onInvalidValue={onInvalidValue}
      />

      <DateTimeField
        id={`${prefix}-end`}
        label="Event end"
        value={values.endsAt}
        min={
          values.startsAt
            ? addMinutes(values.startsAt, 1)
            : minimumDateTime
        }
        onChange={(value) => update("endsAt", value)}
        onInvalidValue={onInvalidValue}
      />

      <DateTimeField
        id={`${prefix}-deadline`}
        label="Registration deadline"
        value={values.registrationDeadline}
        min={minimumDateTime}
        max={
          values.startsAt
            ? addMinutes(values.startsAt, -1)
            : undefined
        }
        onChange={(value) =>
          update("registrationDeadline", value)
        }
        onInvalidValue={onInvalidValue}
      />
    </>
  );
}

export default function EventsDashboard() {
  const [events, setEvents] = useState<CredenceEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [expandedEventIds, setExpandedEventIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [createForm, setCreateForm] =
    useState<EventFormValues>(EMPTY_FORM);

  const [creating, setCreating] = useState(false);

  const [editingEventId, setEditingEventId] =
    useState<string | null>(null);

  const [editForm, setEditForm] =
    useState<EventFormValues>(EMPTY_FORM);

  const [savingEdit, setSavingEdit] = useState(false);

  const [extensionEventId, setExtensionEventId] = useState<string | null>(null);
  const [extensionEndAt, setExtensionEndAt] = useState("");
  const [savingExtension, setSavingExtension] = useState(false);
  const extensionFormRef = useRef<HTMLFormElement | null>(null);

  const [busyEventAction, setBusyEventAction] =
    useState<string | null>(null);

  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);

  const [confirmationError, setConfirmationError] = useState("");

  const [minimumDateTime, setMinimumDateTime] = useState("");
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const currentTimeRef = useRef(0);
  const [minimumStartDateTime, setMinimumStartDateTime] =
    useState("");

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    function refreshDateRestrictions() {
      const currentTime = Date.now();
      currentTimeRef.current = currentTime;
      setCurrentTimeMs(currentTime);

      const nextMinute = getNextMinuteLocal();
      const earliestStart = addMinutes(nextMinute, 1);

      setMinimumDateTime(nextMinute);
      setMinimumStartDateTime(earliestStart);

      setCreateForm((current) =>
        clearExpiredDates(current, nextMinute, earliestStart)
      );

      setEditForm((current) =>
        clearExpiredDates(current, nextMinute, earliestStart)
      );
    }

    refreshDateRestrictions();

    const interval = window.setInterval(
      refreshDateRestrictions,
      15000
    );

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!pendingConfirmation) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busyEventAction) {
        setPendingConfirmation(null);
        setConfirmationError("");
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () =>
      window.removeEventListener("keydown", handleKeyDown);
  }, [pendingConfirmation, busyEventAction]);

  const loadEvents = useCallback(async (silent = false) => {
    try {
      const response = await fetch("/api/events", {
        cache: "no-store",
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to load events.");
      }

      const nextEvents = data.events ?? [];
      setEvents(nextEvents);
      const currentTime = currentTimeRef.current;
      setExtensionEventId((current) => {
        if (!current) return current;
        const activeEvent = nextEvents.find((item) => item.id === current);
        return activeEvent?.status === "published" &&
          activeEvent.endsAt !== null &&
          new Date(activeEvent.endsAt).getTime() > currentTime
          ? current
          : null;
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load events."
      );
    } finally {
      if (!silent) {
        setLoadingEvents(false);
      }
    }
  }, []);

  // Refresh event cards in the background without reloading the page.
  // Hidden tabs are paused to avoid unnecessary requests.
  useEffect(() => {
    let inFlight = false;

    const refresh = async (silent = true, allowHidden = false) => {
      if (
        (!allowHidden && document.visibilityState !== "visible") ||
        inFlight
      ) {
        return;
      }

      inFlight = true;

      try {
        await loadEvents(silent);
      } finally {
        inFlight = false;
      }
    };

    // Defer the initial request until after the effect has completed.
    // This avoids React's set-state-in-effect lint rule while preserving
    // the initial loading indicator.
    const initialLoadTimeout = window.setTimeout(() => {
      void refresh(false, true);
    }, 0);

    const interval = window.setInterval(() => {
      void refresh(true);
    }, 15000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refresh(true);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.clearTimeout(initialLoadTimeout);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadEvents]);

  // Success messages are temporary. Errors remain until dismissed or resolved.
  useEffect(() => {
    if (!notice) return;

    const timeout = window.setTimeout(() => setNotice(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!extensionEventId) return;

    const frame = window.requestAnimationFrame(() => {
      extensionFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [extensionEventId]);

  function toggleEventExpanded(eventId: string) {
    setExpandedEventIds((current) => {
      const next = new Set(current);
      if (next.has(eventId)) {
        next.delete(eventId);
      } else {
        next.add(eventId);
      }
      return next;
    });
  }

  function updateCreateForm(
    field: keyof EventFormValues,
    value: string
  ) {
    setCreateForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function updateEditForm(
    field: keyof EventFormValues,
    value: string
  ) {
    setEditForm((current) => ({
      ...current,
      [field]: value,
    }));
  }

  function handleCreateStartChange(value: string) {
    const minimum = minimumDateTime || getNextMinuteLocal();
    const earliest = addMinutes(minimum, 1);

    setCreateForm((current) =>
      adjustDatesAfterStartChange(
        current,
        value,
        minimum,
        earliest
      )
    );
  }

  function handleEditStartChange(value: string) {
    const minimum = minimumDateTime || getNextMinuteLocal();
    const earliest = addMinutes(minimum, 1);

    setEditForm((current) =>
      adjustDatesAfterStartChange(
        current,
        value,
        minimum,
        earliest
      )
    );
  }

  async function handleCreateEvent(
    formEvent: SubmitEvent<HTMLFormElement>
  ) {
    formEvent.preventDefault();

    setError("");
    setNotice("");

    const minimum = getNextMinuteLocal();
    const earliestStart = addMinutes(minimum, 1);

    const dateError = validateFormDates(
      createForm,
      minimum,
      earliestStart
    );

    if (dateError) {
      setError(dateError);
      return;
    }

    setCreating(true);

    try {
      const response = await fetch("/api/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: createForm.title,
          description: createForm.description || undefined,
          venue: createForm.venue || undefined,
          startsAt: toApiDate(createForm.startsAt),
          endsAt: toApiDate(createForm.endsAt),
          registrationDeadline: toApiDate(
            createForm.registrationDeadline
          ),
        }),
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to create event.");
      }

      if (data.event) {
        setEvents((current) => [data.event!, ...current]);
        setExpandedEventIds((current) => new Set(current).add(data.event!.id));
      }

      setCreateForm(EMPTY_FORM);
      setNotice(data.message || "Event created successfully.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to create event."
      );
    } finally {
      setCreating(false);
    }
  }

  function startEditing(event: CredenceEvent) {
    setError("");
    setNotice("");

    setEditingEventId(event.id);

    setEditForm({
      title: event.title,
      description: event.description ?? "",
      venue: event.venue ?? "",
      startsAt: toLocalDateTime(event.startsAt),
      endsAt: toLocalDateTime(event.endsAt),
      registrationDeadline: toLocalDateTime(
        event.registrationDeadline
      ),
    });
  }

  async function handleUpdateEvent(
    formEvent: SubmitEvent<HTMLFormElement>
  ) {
    formEvent.preventDefault();

    if (!editingEventId) return;

    setError("");
    setNotice("");

    const minimum = getNextMinuteLocal();
    const earliestStart = addMinutes(minimum, 1);

    const dateError = validateFormDates(
      editForm,
      minimum,
      earliestStart
    );

    if (dateError) {
      setError(dateError);
      return;
    }

    setSavingEdit(true);

    try {
      const response = await fetch(
        `/api/events/id?id=${encodeURIComponent(editingEventId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: editForm.title,
            description: editForm.description || null,
            venue: editForm.venue || null,
            startsAt: toApiDate(editForm.startsAt),
            endsAt: toApiDate(editForm.endsAt),
            registrationDeadline: toApiDate(
              editForm.registrationDeadline
            ),
          }),
        }
      );

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(data.error || "Unable to update event.");
      }

      if (data.event) {
        setEvents((current) =>
          current.map((event) =>
            event.id === data.event!.id ? data.event! : event
          )
        );
      }

      setEditingEventId(null);
      setNotice(data.message || "Event updated successfully.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update event."
      );
    } finally {
      setSavingEdit(false);
    }
  }

  function startExtendingEvent(event: CredenceEvent) {
    if (!event.endsAt || new Date(event.endsAt).getTime() <= currentTimeRef.current) {
      setError("This event has reached its scheduled end and can no longer be extended.");
      return;
    }

    setError("");
    setNotice("");
    setExtensionEventId(event.id);
    setExtensionEndAt(addMinutes(toLocalDateTime(event.endsAt), 30));
  }

  async function handleExtendEvent(
    formEvent: SubmitEvent<HTMLFormElement>,
    event: CredenceEvent
  ) {
    formEvent.preventDefault();
    setError("");
    setNotice("");

    const currentEnd = event.endsAt ? new Date(event.endsAt).getTime() : NaN;
    const requestedEnd = extensionEndAt ? new Date(extensionEndAt).getTime() : NaN;

    if (
      !Number.isFinite(currentEnd) ||
      !Number.isFinite(requestedEnd) ||
      requestedEnd <= currentEnd ||
      requestedEnd <= currentTimeRef.current
    ) {
      setError("Choose a new end time later than the current event end time.");
      return;
    }

    setSavingExtension(true);

    try {
      const response = await fetch("/api/events/id/extend", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: event.id,
          endsAt: toApiDate(extensionEndAt),
        }),
      });

      const data = (await response.json()) as ApiResponse;
      if (!response.ok) {
        throw new Error(data.error || "Unable to extend the event.");
      }

      if (data.event) {
        setEvents((current) =>
          current.map((item) => item.id === data.event!.id ? data.event! : item)
        );
      }

      setExtensionEventId(null);
      setExtensionEndAt("");
      setNotice(data.message || "Event end time extended successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to extend the event.");
    } finally {
      setSavingExtension(false);
    }
  }

  async function executeEventAction(
    event: CredenceEvent,
    action: EventAction
  ) {
    setError("");
    setNotice("");
    setConfirmationError("");
    setBusyEventAction(event.id);

    try {
      const isDelete = action === "delete";

      const url = isDelete
        ? `/api/events/id?id=${encodeURIComponent(event.id)}`
        : `/api/events/id/${action}?id=${encodeURIComponent(event.id)}`;

      const response = await fetch(url, {
        method: isDelete ? "DELETE" : "POST",
      });

      const data = (await response.json()) as ApiResponse;

      if (!response.ok) {
        throw new Error(
          data.error || `Unable to ${action} event.`
        );
      }

      if (isDelete) {
        setEvents((current) =>
          current.filter((item) => item.id !== event.id)
        );

        if (editingEventId === event.id) {
          setEditingEventId(null);
          setEditForm(EMPTY_FORM);
        }

        setNotice(data.message || "Draft event deleted successfully.");
      } else {
        if (data.event) {
          setEvents((current) =>
            current.map((currentEvent) =>
              currentEvent.id === data.event!.id
                ? data.event!
                : currentEvent
            )
          );
        }

        if (action === "close") {
          setExtensionEventId(null);
          setExtensionEndAt("");
        }

        setNotice(
          data.message ||
            `Event ${action === "publish" ? "published" : "closed"} successfully.`
        );
      }

      setPendingConfirmation(null);
      setConfirmationError("");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : `Unable to ${action} event.`;

      if (action === "publish") {
        setError(message);
      } else {
        setConfirmationError(message);
      }
    } finally {
      setBusyEventAction(null);
    }
  }

  function handleDeleteEvent(event: CredenceEvent) {
    if (event.status !== "draft") {
      setError("Only draft events can be deleted.");
      return;
    }

    setError("");
    setNotice("");
    setConfirmationError("");

    setPendingConfirmation({
      event,
      action: "delete",
    });
  }

  function getPublishError(event: CredenceEvent) {
    if (
      !event.startsAt ||
      !event.endsAt ||
      !event.registrationDeadline
    ) {
      return "All three date and time fields are required before publishing.";
    }

    const start = new Date(event.startsAt).getTime();
    const end = new Date(event.endsAt).getTime();
    const deadline = new Date(
      event.registrationDeadline
    ).getTime();

    if (start <= currentTimeRef.current) {
      return "Event start time must be in the future.";
    }

    if (end <= start) {
      return "Event end must be after the event start.";
    }

    if (deadline <= currentTimeRef.current || deadline >= start) {
      return "Registration deadline must be in the future and before the event starts.";
    }

    return "";
  }

  async function handleEventAction(
    event: CredenceEvent,
    action: "publish" | "close"
  ) {
    if (action === "close") {
      setError("");
      setNotice("");
      setConfirmationError("");

      setPendingConfirmation({
        event,
        action: "close",
      });

      return;
    }

    const publishError = getPublishError(event);

    if (publishError) {
      setError(publishError);
      setNotice("");
      return;
    }

    await executeEventAction(event, "publish");
  }

  async function confirmPendingAction() {
    if (!pendingConfirmation) return;

    const { event, action } = pendingConfirmation;

    await executeEventAction(event, action);
  }

  const isConfirmationOpen = pendingConfirmation !== null;
  const confirmationIsDelete =
    pendingConfirmation?.action === "delete";

  const confirmationBusy =
    pendingConfirmation !== null &&
    busyEventAction === pendingConfirmation.event.id;

  return (
    <section className="mt-10">
      {error && (
        <div
          role="alert"
          className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setError("")}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700"
        >
          {notice}
        </div>
      )}

      <div className="grid items-start gap-8 lg:grid-cols-[380px_1fr]">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <p className="text-sm font-bold tracking-widest text-blue-600">
            NEW EVENT
          </p>

          <h2 className="mt-2 text-2xl font-bold">
            Create an event
          </h2>

          <p className="mt-2 text-sm leading-6 text-slate-500">
            All three event dates are required to create an event.
          </p>

          <form
            onSubmit={handleCreateEvent}
            className="mt-6 space-y-4"
          >
            <EventFormFields
              prefix="create"
              values={createForm}
              update={updateCreateForm}
              updateStart={handleCreateStartChange}
              minimumDateTime={minimumDateTime}
              minimumStartDateTime={minimumStartDateTime}
              onInvalidValue={setError}
            />

            <p className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-800">
              Event start must be in the future. Event end must
              be after the start. Registration must close before
              the event begins.
            </p>

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creating ? "Creating event..." : "Create draft event"}
            </button>
          </form>
        </div>

        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm font-bold tracking-widest text-blue-600">
                EVENT MANAGEMENT
              </p>

              <h2 className="mt-2 text-2xl font-bold">
                Your events
              </h2>

              <p className="mt-2 text-sm text-slate-500">
                Published events close automatically at their scheduled end. You can extend them or close them early.
              </p>
            </div>

            <span className="rounded-full bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">
              {events.length} {events.length === 1 ? "event" : "events"}
            </span>
          </div>

          {loadingEvents ? (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500">
              Loading your events...
            </div>
          ) : events.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <h3 className="text-lg font-semibold text-slate-800">
                No events yet
              </h3>

              <p className="mt-2 text-sm text-slate-500">
                Create your first event using the form.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              {events.map((event) => {
                const expanded = expandedEventIds.has(event.id);
                return (
                  <article
                    key={event.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:border-blue-200 hover:bg-blue-50/20 hover:shadow-md sm:p-6"
                  >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words text-xl font-bold text-slate-900">
                        {event.title}
                      </h3>

                      <p className="mt-1 text-xs text-slate-400">
                        Event ID: {event.id}
                      </p>

                      <p className="mt-2 text-xs text-slate-500">
                        {event.venue ? `Venue: ${event.venue} Â· ` : ""}
                        Starts {formatDate(event.startsAt)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`rounded-full px-3 py-1.5 text-xs font-bold capitalize ${statusStyle(event.status)}`}
                      >
                        {event.status}
                      </span>

                      <button
                        type="button"
                        onClick={() => toggleEventExpanded(event.id)}
                        aria-label={expanded ? `Collapse ${event.title} details` : `Expand ${event.title} details`}
                        aria-expanded={expanded}
                        aria-controls={`event-details-${event.id}`}
                        title={expanded ? "Collapse event details" : "Expand event details"}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition duration-200 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
                      >
                        <svg
                          viewBox="0 0 20 20"
                          fill="none"
                          aria-hidden="true"
                          className={`h-4 w-4 transition-transform duration-200 ${expanded ? "rotate-90" : ""}`}
                        >
                          <path
                            d="m7.5 5 5 5-5 5"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div
                      id={`event-details-${event.id}`}
                      className="mt-5 border-t border-slate-100 pt-5"
                    >

                  {event.description && (
                    <p className="mt-4 text-sm leading-6 text-slate-600">
                      {event.description}
                    </p>
                  )}

                  <div className="mt-5 grid gap-4 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
                    <div>
                      <p className="font-semibold text-slate-700">Venue</p>
                      <p className="mt-1 text-slate-500">
                        {event.venue || "Not set"}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-700">
                        Event starts
                      </p>
                      <p className="mt-1 text-slate-500">
                        {formatDate(event.startsAt)}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-700">
                        Event ends
                      </p>
                      <p className="mt-1 text-slate-500">
                        {formatDate(event.endsAt)}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-700">
                        Registration deadline
                      </p>
                      <p className="mt-1 text-slate-500">
                        {formatDate(event.registrationDeadline)}
                      </p>
                    </div>
                  </div>

                  {extensionEventId === event.id && (
                    <form
                      ref={extensionFormRef}
                      onSubmit={(formEvent) => handleExtendEvent(formEvent, event)}
                      className="mt-6 scroll-mt-24 space-y-4 rounded-xl border border-violet-100 bg-violet-50/50 p-5"
                    >
                      <div>
                        <h4 className="font-bold text-slate-900">Extend event end time</h4>
                        <p className="mt-1 text-sm leading-6 text-slate-600">
                          Choose a later end time. Check-in will remain available until this revised time.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor={`extend-end-${event.id}`}
                          className="mb-2 block text-sm font-medium text-slate-700"
                        >
                          New event end time *
                        </label>
                        <input
                          id={`extend-end-${event.id}`}
                          type="datetime-local"
                          value={extensionEndAt}
                          min={addMinutes(toLocalDateTime(event.endsAt), 1)}
                          onChange={(inputEvent) => setExtensionEndAt(inputEvent.target.value)}
                          required
                          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                        />
                      </div>

                      <div className="flex flex-wrap gap-3">
                        <button
                          type="submit"
                          disabled={savingExtension}
                          className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-700 disabled:opacity-60"
                        >
                          {savingExtension ? "Saving..." : "Save new end time"}
                        </button>
                        <button
                          type="button"
                          disabled={savingExtension}
                          onClick={() => {
                            setExtensionEventId(null);
                            setExtensionEndAt("");
                          }}
                          className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <EventParticipantsPanel
                    eventId={event.id}
                    slug={event.slug}
                    eventStatus={event.status}
                  />

                  {editingEventId === event.id && (
                    <form
                      onSubmit={handleUpdateEvent}
                      className="mt-6 space-y-4 rounded-xl border border-blue-100 bg-blue-50/50 p-5"
                    >
                      <h4 className="font-bold text-slate-900">
                        Edit draft event
                      </h4>

                      <EventFormFields
                        prefix={`edit-${event.id}`}
                        values={editForm}
                        update={updateEditForm}
                        updateStart={handleEditStartChange}
                        minimumDateTime={minimumDateTime}
                        minimumStartDateTime={minimumStartDateTime}
                        onInvalidValue={setError}
                      />

                      <div className="flex flex-wrap gap-3">
                        <button
                          type="submit"
                          disabled={savingEdit}
                          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                          {savingEdit ? "Saving..." : "Save changes"}
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditingEventId(null)}
                          disabled={savingEdit}
                          className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="mt-5 flex flex-wrap gap-3">
                    {event.status === "draft" && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEditing(event)}
                          disabled={
                            busyEventAction === event.id ||
                            savingEdit ||
                            editingEventId !== null
                          }
                          className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleEventAction(event, "publish")
                          }
                          disabled={
                            busyEventAction === event.id ||
                            editingEventId !== null
                          }
                          className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {busyEventAction === event.id
                            ? "Processing..."
                            : "Publish event"}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(event)}
                          disabled={busyEventAction === event.id}
                          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Delete event
                        </button>
                      </>
                    )}

                    {event.status === "published" && (
                      <>
                        <button
                          type="button"
                          onClick={() => startExtendingEvent(event)}
                          disabled={
                            busyEventAction === event.id ||
                            !event.endsAt ||
                            !currentTimeMs ||
                            new Date(event.endsAt).getTime() <= currentTimeMs ||
                            extensionEventId !== null
                          }
                          className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-700 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Extend event
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleEventAction(event, "close")
                          }
                          disabled={busyEventAction === event.id}
                          className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                        >
                          Close event
                        </button>
                      </>
                    )}

                    {event.status === "closed" && (
                      <p className="text-sm font-medium text-slate-500">
                        This event is closed.
                      </p>
                    )}
                  </div>
                  </div>
                  )}
                </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {isConfirmationOpen && pendingConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirmation-title"
            aria-describedby="confirmation-description"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
              <h2
                id="confirmation-title"
                className="text-lg font-bold text-slate-900"
              >
                {confirmationIsDelete
                  ? "Delete draft event"
                  : "Close published event"}
              </h2>

              <button
                type="button"
                onClick={() => {
                  if (!confirmationBusy) {
                    setPendingConfirmation(null);
                    setConfirmationError("");
                  }
                }}
                disabled={confirmationBusy}
                aria-label="Close confirmation"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <span className="text-2xl leading-none">×</span>
              </button>
            </div>

            <div className="px-6 py-7 text-center">
              <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-red-50">
                {confirmationIsDelete ? (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className="size-8 text-red-600"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14M10 10v6m4-6v6"
                    />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className="size-8 text-red-600"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 9v4m0 4h.01M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3l-7.5-13.1a2 2 0 0 0-3.4 0Z"
                    />
                  </svg>
                )}
              </div>

              <h3 className="mt-5 text-xl font-bold text-slate-900">
                {confirmationIsDelete
                  ? "Are you sure?"
                  : "Close this event?"}
              </h3>

              <p
                id="confirmation-description"
                className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-500"
              >
                {confirmationIsDelete
                  ? "You are about to permanently delete"
                  : "You are about to close"}{" "}
                <span className="font-semibold text-slate-800">
                  &quot;{pendingConfirmation.event.title}&quot;
                </span>
                {confirmationIsDelete
                  ? ". This action cannot be undone."
                  : ". This event will no longer be in the published state."}
              </p>

              {confirmationError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700"
                >
                  {confirmationError}
                </p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-slate-100 bg-slate-50 px-6 py-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={confirmationBusy}
                onClick={() => {
                  setPendingConfirmation(null);
                  setConfirmationError("");
                }}
                className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={confirmationBusy}
                onClick={confirmPendingAction}
                className="rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {confirmationBusy
                  ? "Please wait..."
                  : confirmationIsDelete
                    ? "Delete event"
                    : "Close event"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}