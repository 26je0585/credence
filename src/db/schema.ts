
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

// Event status options
export const eventStatusEnum = pgEnum("event_status", [
  "draft",
  "published",
  "closed",
]);

// Participant type options
export const participantTypeEnum = pgEnum("participant_type", [
  "student",
  "external",
]);

// Organizers table
export const organizers = pgTable("organizers", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", {
    withTimezone: true,
  }).defaultNow().notNull(),
});

// Events table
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
  }),

  endsAt: timestamp("ends_at", {
    withTimezone: true,
  }),

  registrationDeadline: timestamp("registration_deadline", {
    withTimezone: true,
  }),

  status: eventStatusEnum("status").default("draft").notNull(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
  }).defaultNow().notNull(),

  updatedAt: timestamp("updated_at", {
    withTimezone: true,
  }).defaultNow().notNull(),
});

// Registrations table
export const registrations = pgTable("registrations", {
  id: uuid("id").defaultRandom().primaryKey(),

  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),

  attendeeName: varchar("attendee_name", { length: 160 }).notNull(),
  attendeeEmail: varchar("attendee_email", { length: 255 }).notNull(),

  participantType: participantTypeEnum("participant_type").notNull(),

  ticketCode: varchar("ticket_code", { length: 64 }).notNull().unique(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
  }).defaultNow().notNull(),
});

// Sessions table
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    organizerId: uuid("organizer_id")
      .notNull()
      .references(() => organizers.id, { onDelete: "cascade" }),

    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    }).defaultNow().notNull(),
  },
  (table) => ({
    organizerIdIdx: index("sessions_organizer_id_idx").on(
      table.organizerId
    ),
    expiresAtIdx: index("sessions_expires_at_idx").on(
      table.expiresAt
    ),
  })
);
