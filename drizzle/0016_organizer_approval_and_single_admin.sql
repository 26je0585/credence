-- Existing organizer accounts remain usable after this migration.
-- Only accounts created after the migration receive the pending default.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type
    WHERE typname = 'organizer_approval_status'
      AND typnamespace = 'public'::regnamespace
  ) THEN
    CREATE TYPE public.organizer_approval_status AS ENUM (
      'pending',
      'approved',
      'rejected'
    );
  END IF;
END $$;

ALTER TABLE public.organizers
  ADD COLUMN IF NOT EXISTS approval_status public.organizer_approval_status;

UPDATE public.organizers
SET approval_status = 'approved'
WHERE approval_status IS NULL;

ALTER TABLE public.organizers
  ALTER COLUMN approval_status SET DEFAULT 'pending';

ALTER TABLE public.organizers
  ALTER COLUMN approval_status SET NOT NULL;

ALTER TABLE public.organizers
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

CREATE INDEX IF NOT EXISTS organizers_approval_status_created_at_idx
  ON public.organizers (approval_status, created_at DESC);

-- The fixed row ID is used by the server to enforce a single active admin
-- session. No administrator account can be created through public signup.
CREATE TABLE IF NOT EXISTS public.admin_sessions (
  id uuid PRIMARY KEY CHECK (id = '00000000-0000-4000-8000-000000000001'::uuid),
  token_hash varchar(64) NOT NULL UNIQUE,
  credential_fingerprint varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_sessions_expires_at_idx
  ON public.admin_sessions (expires_at);
