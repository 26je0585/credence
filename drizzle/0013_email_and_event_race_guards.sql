-- Only real organizer/staff accounts reserve account roles.
-- Public participant registrations and pending invitations are not verified account identities.
CREATE OR REPLACE FUNCTION credence_claim_account_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  normalized_email varchar(255);
  requested_role varchar(20) := TG_ARGV[0];
BEGIN
  IF TG_TABLE_NAME = 'registrations' THEN
    normalized_email := lower(trim(NEW.attendee_email));
    NEW.attendee_email := normalized_email;
    RETURN NEW;
  END IF;

  normalized_email := lower(trim(NEW.email));
  NEW.email := normalized_email;

  -- Serialize account-role claims and invitations for this email. Pending
  -- invitations do not reserve the role, but must not target an organizer
  -- account. The same lock is used when a real organizer/staff account claims it.
  PERFORM pg_advisory_xact_lock(hashtextextended(normalized_email, 0));

  IF TG_TABLE_NAME = 'staff_invitations' THEN
    IF EXISTS (
      SELECT 1
      FROM account_email_registry
      WHERE email = normalized_email
        AND account_type <> 'staff'
    ) THEN
      RAISE EXCEPTION USING
        MESSAGE = 'CREDENCE_EMAIL_ROLE_CONFLICT',
        ERRCODE = '23505',
        CONSTRAINT = 'account_email_registry_role_conflict';
    END IF;

    RETURN NEW;
  END IF;

  INSERT INTO account_email_registry (email, account_type)
  VALUES (normalized_email, requested_role)
  ON CONFLICT (email) DO UPDATE
    SET account_type = account_email_registry.account_type
    WHERE account_email_registry.account_type = EXCLUDED.account_type;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      MESSAGE = 'CREDENCE_EMAIL_ROLE_CONFLICT',
      ERRCODE = '23505',
      CONSTRAINT = 'account_email_registry_role_conflict';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credence_refresh_account_email_registry(
  input_email varchar(255)
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  normalized_email varchar(255) := lower(trim(input_email));
  role_count integer;
  resolved_role varchar(20);
BEGIN
  SELECT count(*), min(account_type)
  INTO role_count, resolved_role
  FROM (
    SELECT 'organizer'::varchar(20) AS account_type
    WHERE EXISTS (
      SELECT 1 FROM organizers
      WHERE lower(trim(organizers.email)) = normalized_email
    )

    UNION

    SELECT 'staff'::varchar(20) AS account_type
    WHERE EXISTS (
      SELECT 1 FROM staff_accounts
      WHERE lower(trim(staff_accounts.email)) = normalized_email
    )
  ) AS current_roles;

  IF role_count = 0 THEN
    DELETE FROM account_email_registry
    WHERE email = normalized_email;
  ELSE
    INSERT INTO account_email_registry (email, account_type)
    VALUES (
      normalized_email,
      CASE WHEN role_count > 1 THEN 'conflict' ELSE resolved_role END
    )
    ON CONFLICT (email) DO UPDATE
      SET account_type = EXCLUDED.account_type;
  END IF;
END;
$$;
--> statement-breakpoint
-- Remove stale reservations created only by participant records or invitations.
DELETE FROM account_email_registry;
--> statement-breakpoint
INSERT INTO account_email_registry (email, account_type)
SELECT
  email,
  CASE
    WHEN count(DISTINCT account_type) > 1 THEN 'conflict'
    ELSE min(account_type)
  END
FROM (
  SELECT lower(trim(email)) AS email, 'organizer'::varchar(20) AS account_type
  FROM organizers
  UNION ALL
  SELECT lower(trim(email)) AS email, 'staff'::varchar(20) AS account_type
  FROM staff_accounts
) AS current_accounts
WHERE email <> ''
GROUP BY email;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credence_require_published_event_for_registration()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_event_status event_status;
BEGIN
  SELECT status
  INTO current_event_status
  FROM events
  WHERE id = NEW.event_id
  FOR UPDATE;

  IF NOT FOUND OR current_event_status <> 'published' THEN
    RAISE EXCEPTION USING
      MESSAGE = 'CREDENCE_EVENT_NOT_PUBLISHED',
      ERRCODE = '23514',
      CONSTRAINT = 'registration_requires_published_event';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER registrations_require_published_event
BEFORE INSERT OR UPDATE OF event_id ON registrations
FOR EACH ROW EXECUTE FUNCTION credence_require_published_event_for_registration();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credence_require_published_event_for_check_in()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_event_status event_status;
  registration_event_id uuid;
BEGIN
  SELECT status
  INTO current_event_status
  FROM events
  WHERE id = NEW.event_id
  FOR UPDATE;

  IF NOT FOUND OR current_event_status <> 'published' THEN
    RAISE EXCEPTION USING
      MESSAGE = 'CREDENCE_EVENT_NOT_PUBLISHED',
      ERRCODE = '23514',
      CONSTRAINT = 'check_in_requires_published_event';
  END IF;

  SELECT event_id
  INTO registration_event_id
  FROM registrations
  WHERE id = NEW.registration_id;

  IF NOT FOUND OR registration_event_id <> NEW.event_id THEN
    RAISE EXCEPTION USING
      MESSAGE = 'CREDENCE_CHECK_IN_EVENT_MISMATCH',
      ERRCODE = '23514',
      CONSTRAINT = 'check_ins_registration_event_match';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER check_ins_require_published_event
BEFORE INSERT ON check_ins
FOR EACH ROW EXECUTE FUNCTION credence_require_published_event_for_check_in();
