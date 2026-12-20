
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
--> statement-breakpoint

ALTER TABLE "registrations"
DROP CONSTRAINT IF EXISTS "registrations_ticket_code_unique";
--> statement-breakpoint

DROP INDEX IF EXISTS "registrations_ticket_code_unique";
--> statement-breakpoint

ALTER TABLE "registrations"
RENAME COLUMN "ticket_code" TO "ticket_code_hash";
--> statement-breakpoint

UPDATE "registrations"
SET "ticket_code_hash" = encode(
    digest("ticket_code_hash", 'sha256'),
    'hex'
);
--> statement-breakpoint

ALTER TABLE "registrations"
ADD COLUMN "ticket_revoked_at" timestamp with time zone;
--> statement-breakpoint

ALTER TABLE "registrations"
ADD CONSTRAINT "registrations_ticket_code_hash_unique"
UNIQUE ("ticket_code_hash");
--> statement-breakpoint

CREATE TABLE "ticket_check_in_previews" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "staff_account_id" uuid NOT NULL,
    "event_id" uuid NOT NULL,
    "registration_id" uuid NOT NULL,
    "token_hash" varchar(64) NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "used_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "ticket_check_in_previews_token_hash_unique"
        UNIQUE ("token_hash")
);
--> statement-breakpoint

CREATE TABLE "ticket_scan_attempts" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "staff_account_id" uuid NOT NULL,
    "event_id" uuid NOT NULL,
    "attempted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

ALTER TABLE "ticket_check_in_previews"
ADD CONSTRAINT "ticket_check_in_previews_staff_account_id_staff_accounts_id_fk"
FOREIGN KEY ("staff_account_id")
REFERENCES "public"."staff_accounts"("id")
ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "ticket_check_in_previews"
ADD CONSTRAINT "ticket_check_in_previews_event_id_events_id_fk"
FOREIGN KEY ("event_id")
REFERENCES "public"."events"("id")
ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "ticket_check_in_previews"
ADD CONSTRAINT "ticket_check_in_previews_registration_id_registrations_id_fk"
FOREIGN KEY ("registration_id")
REFERENCES "public"."registrations"("id")
ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "ticket_scan_attempts"
ADD CONSTRAINT "ticket_scan_attempts_staff_account_id_staff_accounts_id_fk"
FOREIGN KEY ("staff_account_id")
REFERENCES "public"."staff_accounts"("id")
ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "ticket_scan_attempts"
ADD CONSTRAINT "ticket_scan_attempts_event_id_events_id_fk"
FOREIGN KEY ("event_id")
REFERENCES "public"."events"("id")
ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

CREATE INDEX "ticket_check_in_previews_staff_idx"
ON "ticket_check_in_previews"
USING btree ("staff_account_id", "expires_at");
--> statement-breakpoint

CREATE INDEX "ticket_check_in_previews_registration_idx"
ON "ticket_check_in_previews"
USING btree ("registration_id");
--> statement-breakpoint

CREATE INDEX "ticket_scan_attempts_staff_attempted_idx"
ON "ticket_scan_attempts"
USING btree ("staff_account_id", "attempted_at");
--> statement-breakpoint

CREATE INDEX "ticket_scan_attempts_event_attempted_idx"
ON "ticket_scan_attempts"
USING btree ("event_id", "attempted_at");
