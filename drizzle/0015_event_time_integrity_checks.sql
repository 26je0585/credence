-- Enforce event time ordering for new and updated rows.
-- NOT VALID avoids failing deployment because of any legacy row; PostgreSQL
-- still enforces these checks for every new or updated row immediately.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_end_after_start_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_end_after_start_check
      CHECK (ends_at > starts_at) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'events_registration_deadline_before_start_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE public.events
      ADD CONSTRAINT events_registration_deadline_before_start_check
      CHECK (registration_deadline < starts_at) NOT VALID;
  END IF;
END $$;
