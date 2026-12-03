import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Global group: users stay in the shared database because they are not owned by a team.
export const users = pgTable(
  "users",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash"),
    googleSub: text("google_sub").unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("users_email_lowercase_check", sql`${table.email} = lower(${table.email})`),
  ],
);

// Global group: refresh tokens follow a user, not a team, so they stay in the shared database.
export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("refresh_tokens_user_id_idx").on(table.userId),
    index("refresh_tokens_family_id_idx").on(table.familyId),
  ],
);

// Global group: team_shards is the routing directory. team_id is only an ID because teams live in shard databases.
export const teamShards = pgTable(
  "team_shards",
  {
    teamId: uuid("team_id").primaryKey(),
    shard: smallint("shard").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("team_shards_shard_check", sql`${table.shard} >= 0`),
  ],
);

// Global group: this lookup connects users to teams, but team_id is only an ID because teams live in shard databases.
export const userTeams = pgTable(
  "user_teams",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teamId: uuid("team_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.teamId] }),
    index("user_teams_team_id_idx").on(table.teamId),
  ],
);

export const invites = pgTable(
  "invites",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    teamId: uuid("team_id").notNull(),
    invitedBy: uuid("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: text("email"),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("invites_team_id_idx").on(table.teamId),
    check("invites_role_check", sql`${table.role} in ('manager', 'staff')`),
  ],
);

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("password_reset_tokens_user_id_idx").on(table.userId)],
);

// Global group: plan definitions are shared product data, not owned by a team.
export const plans = pgTable(
  "plans",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    priceCents: integer("price_cents").notNull(),
    includedSeats: integer("included_seats").notNull(),
    extraSeatCents: integer("extra_seat_cents"),
    maxSeats: integer("max_seats").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("plans_price_cents_check", sql`${table.priceCents} >= 0`),
    check("plans_included_seats_check", sql`${table.includedSeats} > 0`),
    check("plans_max_seats_check", sql`${table.maxSeats} >= ${table.includedSeats}`),
    check(
      "plans_extra_seat_cents_check",
      sql`${table.extraSeatCents} is null or ${table.extraSeatCents} >= 0`,
    ),
  ],
);

export const idempotencyKeyStatus = pgEnum("idempotency_key_status", [
  "in_progress",
  "completed",
]);

// Global group: idempotency keys are per-user payment request guards, not team-owned.
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    status: idempotencyKeyStatus("status").notNull(),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.key] })],
);

export const devices = pgTable(
  "devices",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expoPushToken: text("expo_push_token").notNull().unique(),
    platform: text("platform").notNull(),
    deviceName: text("device_name"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("devices_user_id_idx").on(table.userId),
    check("devices_platform_check", sql`${table.platform} = 'android'`),
  ],
);

export const settings = pgTable("settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  quietEnabled: boolean("quiet_enabled").notNull().default(false),
  quietStartMin: smallint("quiet_start_min").notNull().default(1320),
  quietEndMin: smallint("quiet_end_min").notNull().default(360),
  timeZone: text("time_zone").notNull().default("UTC"),
  notifTypes: jsonb("notif_types")
    .notNull()
    .default(sql`'{"shift_changes":true,"swaps":true,"billing":true}'::jsonb`),
  language: text("language").notNull().default("en"),
  theme: text("theme").notNull().default("system"),
  fieldUpdatedAt: jsonb("field_updated_at")
    .notNull()
    .default(sql`'{}'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (table) => [
  check("settings_quiet_start_min_check", sql`${table.quietStartMin} between 0 and 1439`),
  check("settings_quiet_end_min_check", sql`${table.quietEndMin} between 0 and 1439`),
  check("settings_theme_check", sql`${table.theme} in ('light', 'dark', 'system')`),
]);

// Global group: notification_log stays here because event_id is only a UUID from a shard table.
export const notificationLog = pgTable(
  "notification_log",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    eventId: uuid("event_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("notification_log_event_user_uq").on(table.eventId, table.userId)],
);
