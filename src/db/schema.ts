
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

// ORGANIZERS TABLE
export const organizers = pgTable("organizers", {
  id: uuid("id").defaultRandom().primaryKey(),

  name: varchar("name", { length: 120 }).notNull(),

  email: varchar("email", { length: 255 }).notNull().unique(),

  passwordHash: text("password_hash").notNull(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

// EVENTS TABLE
export const events = pgTable("events", {
  id: uuid("id").defaultRandom().primaryKey(),

  organizerId: uuid("organizer_id")
    .notNull()
    .references(() => organizers.id, { onDelete: "cascade" }),

  title: varchar("title", { length: 180 }).notNull(),

  slug: varchar("slug", { length: 200 }).notNull().unique(),

  description: text("description"),

  venue: varchar("venue", { length: 255 }),

  startsAt: timestamp("starts_at", {
    withTimezone: true,
  }).notNull(),

  endsAt: timestamp("ends_at", {
    withTimezone: true,
  }).notNull(),

  registrationDeadline: timestamp("registration_deadline", {
    withTimezone: true,
  }).notNull(),

  status: eventStatusEnum("status").default("draft").notNull(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// STAFF ACCOUNTS TABLE
export const staffAccounts = pgTable("staff_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),

  name: varchar("name", { length: 120 }).notNull(),

  email: varchar("email", { length: 255 }).notNull().unique(),

  passwordHash: text("password_hash").notNull(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

// EVENT STAFF TABLE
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

    assignedAt: timestamp("assigned_at", {
      withTimezone: true,
    })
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

// REGISTRATIONS TABLE
export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, {
        onDelete: "cascade",
      }),

    attendeeName: varchar("attendee_name", {
      length: 160,
    }).notNull(),

    attendeeEmail: varchar("attendee_email", {
      length: 255,
    }).notNull(),

    participantType: participantTypeEnum("participant_type").notNull(),

    // Only the SHA-256 hash is stored.
    ticketCodeHash: varchar("ticket_code_hash", {
      length: 64,
    })
      .notNull()
      .unique(),

    // A revoked ticket cannot be used for check-in.
    ticketRevokedAt: timestamp("ticket_revoked_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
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

// CHECK-INS TABLE
export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, {
        onDelete: "cascade",
      }),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, {
        onDelete: "cascade",
      }),

    checkedInBy: uuid("checked_in_by").references(() => organizers.id, {
      onDelete: "cascade",
    }),

    staffMemberId: uuid("staff_member_id").references(() => eventStaff.id, {
      onDelete: "restrict",
    }),

    checkedInAt: timestamp("checked_in_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("check_ins_registration_id_unique").on(table.registrationId),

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

// ORGANIZER SESSIONS TABLE
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => organizers.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", {
      length: 64,
    })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("sessions_organizer_id_idx").on(table.organizerId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ],
);

// STAFF SESSIONS TABLE
export const staffSessions = pgTable(
  "staff_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", {
      length: 64,
    })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("staff_sessions_account_id_idx").on(table.staffAccountId),
    index("staff_sessions_expires_at_idx").on(table.expiresAt),
  ],
);

// STAFF INVITATIONS TABLE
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

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    usedAt: timestamp("used_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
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

// INVALID TICKET SCAN ATTEMPTS
export const ticketScanAttempts = pgTable(
  "ticket_scan_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, {
        onDelete: "cascade",
      }),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, {
        onDelete: "cascade",
      }),

    attemptedAt: timestamp("attempted_at", {
      withTimezone: true,
    })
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

// SHORT-LIVED, ONE-TIME CHECK-IN CONFIRMATION TOKENS
export const ticketCheckInPreviews = pgTable(
  "ticket_check_in_previews",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    staffAccountId: uuid("staff_account_id")
      .notNull()
      .references(() => staffAccounts.id, {
        onDelete: "cascade",
      }),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, {
        onDelete: "cascade",
      }),

    registrationId: uuid("registration_id")
      .notNull()
      .references(() => registrations.id, {
        onDelete: "cascade",
      }),

    tokenHash: varchar("token_hash", { length: 64 })
      .notNull()
      .unique(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    usedAt: timestamp("used_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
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
