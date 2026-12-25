CREATE OR REPLACE FUNCTION credence_accept_staff_invitation(
  input_token_hash varchar(64),
  input_name varchar(120),
  input_password_hash text
)
RETURNS TABLE (outcome text)
LANGUAGE plpgsql
AS $$
DECLARE
  candidate_event_id uuid;
  candidate_email varchar(255);
  current_event events%ROWTYPE;
  invitation_row staff_invitations%ROWTYPE;
  staff_id uuid;
  staff_was_created boolean := false;
BEGIN
  -- The first read is intentionally unlocked so we can acquire locks in a
  -- globally consistent order: email advisory lock, event row, invitation row.
  SELECT event_id, email
  INTO candidate_event_id, candidate_email
  FROM staff_invitations
  WHERE token_hash = input_token_hash
    AND used_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invitation_invalid'::text;
    RETURN;
  END IF;

  candidate_email := lower(trim(candidate_email));

  -- Match the lock used by the account-email and pending-invitation triggers.
  PERFORM pg_advisory_xact_lock(
    hashtextextended(candidate_email, 0)
  );

  -- Event closure also locks the event before invalidating invitations.
  SELECT *
  INTO current_event
  FROM events
  WHERE id = candidate_event_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invitation_invalid'::text;
    RETURN;
  END IF;

  -- Recheck the invitation after obtaining the event lock. Cancellation may
  -- have deleted it while this function was waiting.
  SELECT *
  INTO invitation_row
  FROM staff_invitations
  WHERE token_hash = input_token_hash
    AND event_id = candidate_event_id
    AND used_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invitation_invalid'::text;
    RETURN;
  END IF;

  IF invitation_row.expires_at <= clock_timestamp() THEN
    UPDATE staff_invitations
    SET used_at = clock_timestamp()
    WHERE id = invitation_row.id
      AND used_at IS NULL;

    RETURN QUERY SELECT 'invitation_expired'::text;
    RETURN;
  END IF;

  IF current_event.status <> 'published' THEN
    UPDATE staff_invitations
    SET used_at = clock_timestamp()
    WHERE id = invitation_row.id
      AND used_at IS NULL;

    RETURN QUERY SELECT 'event_closed'::text;
    RETURN;
  END IF;

  IF current_event.organizer_id <> invitation_row.organizer_id THEN
    RETURN QUERY SELECT 'invitation_invalid'::text;
    RETURN;
  END IF;

  -- Reuse an existing staff account without changing its password.
  SELECT id
  INTO staff_id
  FROM staff_accounts
  WHERE lower(trim(email)) = candidate_email
  LIMIT 1;

  IF NOT FOUND THEN
    IF input_name IS NULL OR input_password_hash IS NULL THEN
      RETURN QUERY SELECT 'new_account_required'::text;
      RETURN;
    END IF;

    INSERT INTO staff_accounts (name, email, password_hash)
    VALUES (trim(input_name), candidate_email, input_password_hash)
    ON CONFLICT (email) DO NOTHING
    RETURNING id INTO staff_id;

    IF staff_id IS NULL THEN
      -- A concurrent registration may have created the same staff account.
      SELECT id
      INTO staff_id
      FROM staff_accounts
      WHERE lower(trim(email)) = candidate_email
      LIMIT 1;
    ELSE
      staff_was_created := true;
    END IF;
  END IF;

  IF staff_id IS NULL THEN
    RAISE EXCEPTION 'Unable to find or create the staff account';
  END IF;

  -- Reactivate an old event assignment instead of leaving it inactive after
  -- a valid new invitation. Other events and the global account are untouched.
  INSERT INTO event_staff (event_id, staff_account_id, is_active)
  VALUES (candidate_event_id, staff_id, true)
  ON CONFLICT (event_id, staff_account_id)
  DO UPDATE SET is_active = true;

  UPDATE staff_invitations
  SET used_at = clock_timestamp()
  WHERE id = invitation_row.id
    AND used_at IS NULL;

  IF staff_was_created THEN
    RETURN QUERY SELECT 'account_created'::text;
  ELSE
    RETURN QUERY SELECT 'existing_account_assigned'::text;
  END IF;
END;
$$;
--> statement-breakpoint
-- Avoid a lock-order deadlock with event closure. The invitation acceptance
-- function locks email then event, while event closure locks event first.
-- used_at-only updates (acceptance/closure) must not re-acquire the email lock.
DROP TRIGGER IF EXISTS staff_invitations_account_email_claim ON staff_invitations;
--> statement-breakpoint
CREATE TRIGGER staff_invitations_account_email_claim
BEFORE INSERT OR UPDATE OF email ON staff_invitations
FOR EACH ROW EXECUTE FUNCTION credence_claim_account_email('staff');
