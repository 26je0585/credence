CREATE TABLE "auth_rate_limits" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_email_registry" DROP CONSTRAINT "account_email_registry_account_type_check";--> statement-breakpoint
ALTER TABLE "certificates" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "auth_rate_limits_updated_at_idx" ON "auth_rate_limits" USING btree ("updated_at");--> statement-breakpoint
ALTER TABLE "account_email_registry" ADD CONSTRAINT "account_email_registry_account_type_check" CHECK ("account_email_registry"."account_type" IN ('organizer', 'staff', 'participant', 'conflict'));