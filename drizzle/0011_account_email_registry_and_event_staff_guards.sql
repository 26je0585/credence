CREATE TABLE "account_email_registry" (
  "email" varchar(255) PRIMARY KEY NOT NULL,
  "account_type" varchar(20) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "account_email_registry_account_type_check"
    CHECK ("account_type" IN ('organizer', 'staff', 'participant', 'conflict'))
);
--> statement-breakpoint
WITH all_account_emails AS (
  SELECT lower(trim("email")) AS email, 'organizer'::varchar(20) AS account_type
  FROM "organizers"
  UNION ALL
  SELECT lower(trim("email")) AS email, 'staff'::varchar(20) AS account_type
  FROM "staff_accounts"
  UNION ALL
  SELECT lower(trim("attendee_email")) AS email, 'participant'::varchar(20) AS account_type
  FROM "registrations"
  UNION ALL
  SELECT lower(trim("email")) AS email, 'staff'::varchar(20) AS account_type
  FROM "staff_invitations"
  WHERE "used_at" IS NULL
)
INSERT INTO "account_email_registry" ("email", "account_type")
SELECT
  email,
  CASE
    WHEN count(DISTINCT account_type) = 1 THEN min(account_type)
    ELSE 'conflict'
  END
FROM all_account_emails
WHERE email <> ''
GROUP BY email;
--> statement-breakpoint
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
  ELSE
    normalized_email := lower(trim(NEW.email));
    NEW.email := normalized_email;
  END IF;

  -- A closed/accepted invitation no longer reserves an email by itself.
  -- An actual staff_accounts row will continue to reserve it after acceptance.
  IF TG_TABLE_NAME = 'staff_invitations' THEN
    IF NEW.used_at IS NOT NULL THEN
      RETURN NEW;
    END IF;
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
    ) OR EXISTS (
      SELECT 1 FROM staff_invitations
      WHERE lower(trim(staff_invitations.email)) = normalized_email
        AND staff_invitations.used_at IS NULL
    )

    UNION

    SELECT 'participant'::varchar(20) AS account_type
    WHERE EXISTS (
      SELECT 1 FROM registrations
      WHERE lower(trim(registrations.attendee_email)) = normalized_email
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
CREATE OR REPLACE FUNCTION credence_release_old_account_email()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  old_email varchar(255);
BEGIN
  IF TG_TABLE_NAME = 'registrations' THEN
    old_email := lower(trim(OLD.attendee_email));
  ELSE
    old_email := lower(trim(OLD.email));
  END IF;

  PERFORM credence_refresh_account_email_registry(old_email);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER organizers_account_email_claim
BEFORE INSERT OR UPDATE ON organizers
FOR EACH ROW EXECUTE FUNCTION credence_claim_account_email('organizer');
--> statement-breakpoint
CREATE TRIGGER staff_accounts_account_email_claim
BEFORE INSERT OR UPDATE ON staff_accounts
FOR EACH ROW EXECUTE FUNCTION credence_claim_account_email('staff');
--> statement-breakpoint
CREATE TRIGGER registrations_account_email_claim
BEFORE INSERT OR UPDATE ON registrations
FOR EACH ROW EXECUTE FUNCTION credence_claim_account_email('participant');
--> statement-breakpoint
CREATE TRIGGER staff_invitations_account_email_claim
BEFORE INSERT OR UPDATE ON staff_invitations
FOR EACH ROW EXECUTE FUNCTION credence_claim_account_email('staff');
--> statement-breakpoint
CREATE TRIGGER organizers_account_email_release
AFTER UPDATE OR DELETE ON organizers
FOR EACH ROW EXECUTE FUNCTION credence_release_old_account_email();
--> statement-breakpoint
CREATE TRIGGER staff_accounts_account_email_release
AFTER UPDATE OR DELETE ON staff_accounts
FOR EACH ROW EXECUTE FUNCTION credence_release_old_account_email();
--> statement-breakpoint
CREATE TRIGGER registrations_account_email_release
AFTER UPDATE OR DELETE ON registrations
FOR EACH ROW EXECUTE FUNCTION credence_release_old_account_email();
--> statement-breakpoint
CREATE TRIGGER staff_invitations_account_email_release
AFTER UPDATE OR DELETE ON staff_invitations
FOR EACH ROW EXECUTE FUNCTION credence_release_old_account_email();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credence_require_published_event_for_active_staff()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_event_status event_status;
BEGIN
  IF NEW.is_active THEN
    SELECT status
    INTO current_event_status
    FROM events
    WHERE id = NEW.event_id
    FOR UPDATE;

    IF NOT FOUND OR current_event_status <> 'published' THEN
      RAISE EXCEPTION USING
        MESSAGE = 'CREDENCE_EVENT_NOT_PUBLISHED',
        ERRCODE = '23514',
        CONSTRAINT = 'event_staff_active_requires_published_event';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER event_staff_require_published_event
BEFORE INSERT OR UPDATE ON event_staff
FOR EACH ROW EXECUTE FUNCTION credence_require_published_event_for_active_staff();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credence_require_published_event_for_pending_invitation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  current_event_status event_status;
BEGIN
  IF NEW.used_at IS NULL THEN
    SELECT status
    INTO current_event_status
    FROM events
    WHERE id = NEW.event_id
    FOR UPDATE;

    IF NOT FOUND OR current_event_status <> 'published' THEN
      RAISE EXCEPTION USING
        MESSAGE = 'CREDENCE_EVENT_NOT_PUBLISHED',
        ERRCODE = '23514',
        CONSTRAINT = 'staff_invitation_requires_published_event';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER staff_invitations_require_published_event
BEFORE INSERT OR UPDATE ON staff_invitations
FOR EACH ROW EXECUTE FUNCTION credence_require_published_event_for_pending_invitation();
