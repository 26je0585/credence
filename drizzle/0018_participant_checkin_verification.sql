CREATE TABLE "check_in_verifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "check_in_id" uuid NOT NULL,
  "token_hash" varchar(64),
  "expires_at" timestamp with time zone NOT NULL,
  "response" varchar(16) DEFAULT 'pending' NOT NULL,
  "responded_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "check_in_verifications_check_in_unique" UNIQUE ("check_in_id"),
  CONSTRAINT "check_in_verifications_token_hash_unique" UNIQUE ("token_hash"),
  CONSTRAINT "check_in_verifications_response_check"
    CHECK ("response" IN ('pending', 'confirmed', 'disputed')),
  CONSTRAINT "check_in_verifications_state_check"
    CHECK (
      ("response" = 'pending' AND "responded_at" IS NULL AND "token_hash" IS NOT NULL)
      OR
      ("response" IN ('confirmed', 'disputed') AND "responded_at" IS NOT NULL AND "token_hash" IS NULL)
    )
);
--> statement-breakpoint

ALTER TABLE "check_in_verifications"
ADD CONSTRAINT "check_in_verifications_check_in_id_check_ins_id_fk"
FOREIGN KEY ("check_in_id") REFERENCES "public"."check_ins"("id")
ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint

CREATE INDEX "check_in_verifications_response_time_idx"
ON "check_in_verifications" USING btree ("response", "responded_at" DESC);
--> statement-breakpoint

CREATE INDEX "check_in_verifications_expires_at_idx"
ON "check_in_verifications" USING btree ("expires_at");
