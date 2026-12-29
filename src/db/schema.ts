import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  index,
  uniqueIndex,
  boolean,
  check,
  integer,
  jsonb,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const eventStatusEnum = pgEnum("event_status", [
  "draft",
  "published",
  "closed",
]);

export const participantTypeEnum = pgEnum("participant_type", [
  "student",
  "external",
]);

export const organizerApprovalStatusEnum = pgEnum(
  "organizer_approval_status",
  ["pending", "approved", "rejected"],
);

export type FeedbackEvidence = {
  feedbackNumber: number;
  quote: string;
};

export type FeedbackInsight = {
  title: string;
  detail: string;
  evidence: FeedbackEvidence[];
};

export type FeedbackTheme = FeedbackInsight & {
  sentiment: "positive" | "mixed" | "negative";
};

export type FeedbackAction = {
  priority: "high" | "medium" | "low";
  action: string;
  reason: string;
  evidence: FeedbackEvidence[];
};

export type EventFeedbackReport = {
  summary: string;
  summaryEvidence: FeedbackEvidence[];
  overallSentiment: "positive" | "mixed" | "negative";
  themes: FeedbackTheme[];
  strengths: FeedbackInsight[];
  improvements: FeedbackInsight[];
  actionItems: FeedbackAction[];
};

export const organizers = pgTable(
  "organizers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    approvalStatus: organizerApprovalStatusEnum("approval_status")
      .default("pending")
      .notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (table) => [
    index("organizers_approval_status_created_at_idx").on(
      table.approvalStatus,
      table.createdAt.desc(),
    ),
  ],
);

export const accountEmailRegistry = pgTable(
  "account_email_registry",
  {
    email: varchar("email", { length: 255 }).primaryKey(),
    accountType: varchar("account_type", { length: 20 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "account_email_registry_account_type_check",
      sql`${table.accountType} IN ('organizer', 'staff', 'participant', 'conflict')`,
    ),
  ],
);

export const events = pgTable("events", {
  id: uuid("id").defaultRandom().primaryKey(),

  organizerId: uuid("organizer_id")
    .notNull()
    .references(() => organizers.id, { onDelete: "cascade" }),

  title: varchar("title", { length: 180 }).notNull(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  description: text("description"),
  venue: varchar("venue", { length: 255 }),

  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),

  registrationDeadline: timestamp("registration_deadline", {
    withTimezone: true,
  }).notNull(),

  status: eventStatusEnum("status").default("draft").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
}, (table) => [
  check(
    "events_end_after_start_check",
    sql`${table.endsAt} > ${table.startsAt}`,
  ),
  check(
    "events_registration_deadline_before_start_check",
    sql`${table.registrationDeadline} < ${table.startsAt}`,
  ),
]);

export const staffAccounts = pgTable("staff_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const eventStaff = pgTable(
  "event_staff",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "restrict" }),

    isActive: boolean("is_active").default(true).notNull(),

    assignedAt: timestamp("assigned_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("event_staff_event_account_unique").on(
      table.eventId,
      table.staffAccountId,
    ),
    index("event_staff_account_id_idx").on(table.staffAccountId),
  ],
);

// Only the SHA-256 hash of a ticket is stored.
export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    attendeeName: varchar("attendee_name", { length: 160 }).notNull(),

    attendeeEmail: varchar("attendee_email", { length: 255 }).notNull(),

    participantType: participantTypeEnum("participant_type").notNull(),

    ticketCodeHash: varchar("ticket_code_hash", { length: 64 })
      .notNull()
      .unique(),

    ticketRevokedAt: timestamp("ticket_revoked_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("registrations_event_email_unique").on(
      table.eventId,
      table.attendeeEmail,
    ),
  ],
);

export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, { onDelete: "cascade" }),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    checkedInBy: uuid("checked_in_by").references(() => organizers.id, {
      onDelete: "cascade",
    }),

    staffMemberId: uuid("staff_member_id").references(() => eventStaff.id, {
      onDelete: "restrict",
    }),

    checkedInAt: timestamp("checked_in_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("check_ins_registration_id_unique").on(
      table.registrationId,
    ),

    index("check_ins_event_id_idx").on(table.eventId),

    check(
      "check_ins_exactly_one_actor",
      sql`(
        (${table.checkedInBy} IS NOT NULL AND ${table.staffMemberId} IS NULL)
        OR
        (${table.checkedInBy} IS NULL AND ${table.staffMemberId} IS NOT NULL)
      )`,
    ),
  ],
);

// One participant verification per successful check-in. Only a hash of the
// 256-bit response token is stored; the token is cleared after a response.
export const checkInVerifications = pgTable(
  "check_in_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    checkInId: uuid("check_in_id")
      .notNull()
      .references(() => checkIns.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", { length: 64 }),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

    response: varchar("response", { length: 16 })
      .default("pending")
      .notNull(),

    respondedAt: timestamp("responded_at", { withTimezone: true }),

    disputeResolution: varchar("dispute_resolution", { length: 16 }),

    disputeResolvedAt: timestamp("dispute_resolved_at", { withTimezone: true }),

    disputeResolvedBy: uuid("dispute_resolved_by").references(
      () => organizers.id,
      { onDelete: "set null" },
    ),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("check_in_verifications_check_in_unique").on(table.checkInId),
    uniqueIndex("check_in_verifications_token_hash_unique").on(table.tokenHash),
    index("check_in_verifications_response_time_idx").on(
      table.response,
      table.respondedAt.desc(),
    ),
    index("check_in_verifications_expires_at_idx").on(table.expiresAt),
    check(
      "check_in_verifications_response_check",
      sql`${table.response} IN ('pending', 'confirmed', 'disputed')`,
    ),
    check(
      "check_in_verifications_state_check",
      sql`(
        (${table.response} = 'pending' AND ${table.respondedAt} IS NULL AND ${table.tokenHash} IS NOT NULL)
        OR
        (${table.response} IN ('confirmed', 'disputed') AND ${table.respondedAt} IS NOT NULL AND ${table.tokenHash} IS NULL)
      )`,
    ),
    check(
      "check_in_verifications_dispute_resolution_state_check",
      sql`(
        (${table.disputeResolution} IS NULL AND ${table.disputeResolvedAt} IS NULL AND ${table.disputeResolvedBy} IS NULL)
        OR
        (${table.response} = 'disputed' AND ${table.disputeResolution} IN ('cleared', 'invalid') AND ${table.disputeResolvedAt} IS NOT NULL)
      )`,
    ),
  ],
);

// Certificates issued to participants who successfully checked in.
export const certificates = pgTable(
  "certificates",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, { onDelete: "cascade" }),

    certificateNumber: varchar("certificate_number", {
      length: 80,
    }).notNull(),

    issuedAt: timestamp("issued_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    emailSentAt: timestamp("email_sent_at", {
      withTimezone: true,
    }),

    revokedAt: timestamp("revoked_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    uniqueIndex("certificates_registration_id_unique").on(
      table.registrationId,
    ),

    uniqueIndex("certificates_number_unique").on(
      table.certificateNumber,
    ),

    index("certificates_event_id_idx").on(table.eventId),
  ],
);

// Feedback submitted by participants who checked in.
export const eventFeedback = pgTable(
  "event_feedback",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, { onDelete: "cascade" }),

    rating: integer("rating").notNull(),

    comment: text("comment").notNull(),

    // Retained to exclude historical feedback submitted without AI consent.
    aiAnalysisConsent: boolean("ai_analysis_consent")
      .default(false)
      .notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("event_feedback_registration_id_unique").on(
      table.registrationId,
    ),

    index("event_feedback_event_id_idx").on(table.eventId),

    check(
      "event_feedback_rating_range",
      sql`${table.rating} >= 1 AND ${table.rating} <= 5`,
    ),
  ],
);

// The latest AI report for each event is saved for the organizer.
export const eventFeedbackAnalyses = pgTable(
  "event_feedback_analyses",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    responseCount: integer("response_count").notNull(),

    model: varchar("model", { length: 100 }).notNull(),

    report: jsonb("report")
      .$type<EventFeedbackReport>()
      .notNull(),

    generatedAt: timestamp("generated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("event_feedback_analyses_event_id_unique").on(
      table.eventId,
    ),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => organizers.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", { length: 64 })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("sessions_organizer_id_idx").on(table.organizerId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ],
);

// One administrator identity is configured through server-only environment
// variables. A fixed primary key guarantees that only one active admin session
// can exist at a time, even if two sign-in requests arrive close together.
export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: uuid("id").primaryKey(),

    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),

    credentialFingerprint: varchar("credential_fingerprint", {
      length: 64,
    }).notNull(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("admin_sessions_expires_at_idx").on(table.expiresAt),
    check(
      "admin_sessions_singleton_id_check",
      sql`${table.id} = '00000000-0000-4000-8000-000000000001'::uuid`,
    ),
  ],
);

export const staffSessions = pgTable(
  "staff_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", { length: 64 })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("staff_sessions_account_id_idx").on(table.staffAccountId),
    index("staff_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const staffInvitations = pgTable(
  "staff_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => organizers.id, { onDelete: "cascade" }),

    email: varchar("email", { length: 255 }).notNull(),

    tokenHash: varchar("token_hash", { length: 64 })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

    usedAt: timestamp("used_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("staff_invitations_event_email_idx").on(
      table.eventId,
      table.email,
    ),
    index("staff_invitations_expires_at_idx").on(table.expiresAt),
  ],
);

// Short-lived, one-use staff confirmation tokens.
// Only token hashes are stored.
export const ticketCheckInPreviews = pgTable(
  "ticket_check_in_previews",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", { length: 64 })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),

    usedAt: timestamp("used_at", { withTimezone: true }),

    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("ticket_check_in_previews_staff_idx").on(
      table.staffAccountId,
      table.expiresAt,
    ),

    index("ticket_check_in_previews_registration_idx").on(
      table.registrationId,
    ),
  ],
);

// Records scan attempts for rate limiting.
export const ticketScanAttempts = pgTable(
  "ticket_scan_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("ticket_scan_attempts_staff_attempted_idx").on(
      table.staffAccountId,
      table.attemptedAt,
    ),

    index("ticket_scan_attempts_event_attempted_idx").on(
      table.eventId,
      table.attemptedAt,
    ),
  ],
);

// Database-backed rate limiting. The key is a SHA-256 hash,
// so raw email addresses and IP addresses are not stored here.
export const authRateLimits = pgTable(
  "auth_rate_limits",
  {
    key: varchar("key", { length: 64 }).primaryKey(),

    attempts: integer("attempts").default(0).notNull(),

    windowStartedAt: timestamp("window_started_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("auth_rate_limits_updated_at_idx").on(table.updatedAt),
  ],
);