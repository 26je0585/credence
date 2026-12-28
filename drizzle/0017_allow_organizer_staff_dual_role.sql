-- Organizer and staff are separate account roles and may share one email.
-- Keep the registry as a lightweight account-role index, not a cross-role blocker.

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

  -- Serialize account creation and invitations for this email.
  PERFORM pg_advisory_xact_lock(hashtextextended(normalized_email, 0));

  -- A pending invitation does not create an account-role claim. In
  -- particular, it may target an email already used by an organizer.
  IF TG_TABLE_NAME = 'staff_invitations' THEN
    RETURN NEW;
  END IF;

  -- An email may have both an organizer account and a staff account.
  -- The registry stores one representative role; the refresh function below
  -- recalculates it from the actual account tables whenever a role is removed.
  INSERT INTO account_email_registry (email, account_type)
  VALUES (normalized_email, requested_role)
  ON CONFLICT (email) DO UPDATE
    SET account_type = account_email_registry.account_type
    WHERE account_email_registry.account_type = EXCLUDED.account_type
       OR (
         account_email_registry.account_type IN ('organizer', 'staff')
         AND EXCLUDED.account_type IN ('organizer', 'staff')
       );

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
  resolved_role varchar(20);
BEGIN
  -- Prefer organizer as the representative registry value when both roles
  -- exist. If one role is later deleted, the remaining role is recalculated.
  SELECT min(account_type)
  INTO resolved_role
  FROM (
    SELECT 'organizer'::varchar(20) AS account_type
    WHERE EXISTS (
      SELECT 1
      FROM organizers
      WHERE lower(trim(organizers.email)) = normalized_email
    )

    UNION

    SELECT 'staff'::varchar(20) AS account_type
    WHERE EXISTS (
      SELECT 1
      FROM staff_accounts
      WHERE lower(trim(staff_accounts.email)) = normalized_email
    )
  ) AS current_roles;

  IF resolved_role IS NULL THEN
    DELETE FROM account_email_registry
    WHERE email = normalized_email;
  ELSE
    INSERT INTO account_email_registry (email, account_type)
    VALUES (normalized_email, resolved_role)
    ON CONFLICT (email) DO UPDATE
      SET account_type = EXCLUDED.account_type;
  END IF;
END;
$$;
--> statement-breakpoint

-- Rebuild the derived registry so any existing organizer/staff pair is
-- represented as a valid shared email rather than a role conflict.
DELETE FROM account_email_registry;
--> statement-breakpoint

INSERT INTO account_email_registry (email, account_type)
SELECT
  email,
  min(account_type)
FROM (
  SELECT lower(trim(email)) AS email, 'organizer'::varchar(20) AS account_type
  FROM organizers

  UNION ALL

  SELECT lower(trim(email)) AS email, 'staff'::varchar(20) AS account_type
  FROM staff_accounts
) AS current_accounts
WHERE email <> ''
GROUP BY email;