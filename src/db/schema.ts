
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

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
  }).defaultNow().notNull(),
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

  status: eventStatusEnum("status")
    .default("draft")
    .notNull(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
  }).defaultNow().notNull(),

  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
});

// REGISTRATIONS TABLE
export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),

    attendeeName: varchar("attendee_name", {
      length: 160,
    }).notNull(),

    attendeeEmail: varchar("attendee_email", {
      length: 255,
    }).notNull(),

    participantType: participantTypeEnum(
      "participant_type"
    ).notNull(),

    ticketCode: varchar("ticket_code", {
      length: 64,
    }).notNull().unique(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).defaultNow().notNull(),
  },
  (table) => ({
    eventEmailUnique: uniqueIndex(
      "registrations_event_email_unique"
    ).on(table.eventId, table.attendeeEmail),
  })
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

    checkedInBy: uuid("checked_in_by")
      .notNull()
      .references(() => organizers.id, {
        onDelete: "cascade",
      }),

    checkedInAt: timestamp("checked_in_at", {
      withTimezone: true,
    }).defaultNow().notNull(),
  },
  (table) => ({
    // A registration can only be checked in once.
    registrationUnique: uniqueIndex(
      "check_ins_registration_id_unique"
    ).on(table.registrationId),

    // Helps retrieve check-in records for one event.
    eventIdIdx: index("check_ins_event_id_idx").on(table.eventId),
  })
);

// SESSIONS TABLE
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => organizers.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", {
      length: 64,
    }).notNull().unique(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).defaultNow().notNull(),
  },
  (table) => ({
    organizerIdIdx: index(
      "sessions_organizer_id_idx"
    ).on(table.organizerId),

    expiresAtIdx: index(
      "sessions_expires_at_idx"
    ).on(table.expiresAt),
  })
);
