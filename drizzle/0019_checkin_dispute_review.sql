ALTER TABLE "check_in_verifications"
  ADD COLUMN "dispute_resolution" varchar(16),
  ADD COLUMN "dispute_resolved_at" timestamp with time zone,
  ADD COLUMN "dispute_resolved_by" uuid;
--> statement-breakpoint

ALTER TABLE "check_in_verifications"
  ADD CONSTRAINT "check_in_verifications_dispute_resolved_by_organizers_id_fk"
  FOREIGN KEY ("dispute_resolved_by")
  REFERENCES "public"."organizers"("id")
  ON DELETE set null
  ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "check_in_verifications"
  ADD CONSTRAINT "check_in_verifications_dispute_resolution_state_check"
  CHECK (
    (
      "dispute_resolution" IS NULL
      AND "dispute_resolved_at" IS NULL
      AND "dispute_resolved_by" IS NULL
    )
    OR
    (
      "response" = 'disputed'
      AND "dispute_resolution" IN ('cleared', 'invalid')
      AND "dispute_resolved_at" IS NOT NULL
    )
  );
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.credence_guard_disputed_checkin_certificate()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.check_ins AS ci
    INNER JOIN public.check_in_verifications AS civ
      ON civ.check_in_id = ci.id
    WHERE ci.event_id = NEW.event_id
      AND ci.registration_id = NEW.registration_id
      AND civ.response = 'disputed'
      AND civ.dispute_resolution IS DISTINCT FROM 'cleared'
  ) THEN
    RAISE EXCEPTION
      'Certificate issuance is blocked for an unresolved or invalid disputed check-in'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;
--> statement-breakpoint

CREATE TRIGGER "certificates_disputed_checkin_guard"
BEFORE INSERT ON "certificates"
FOR EACH ROW
EXECUTE FUNCTION public.credence_guard_disputed_checkin_certificate();
