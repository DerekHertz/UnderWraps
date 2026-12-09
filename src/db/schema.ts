import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  type PgTableExtraConfigValue,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  ClaimId,
  DraftId,
  FamilyId,
  InviteId,
  InviteToken,
  ItemId,
  ListId,
  MemberId,
  OffListGiftId,
} from "./ids";
import { newInviteToken } from "./ids";

// Invariants live in the database so no code path can break them. Integrity
// that needs a second table (same family, adult-only roles, "not your own
// item") uses composite foreign keys onto a denormalized (id, family_id, ...)
// tuple; the only rule a FK cannot express, "a kid has at least one manager",
// is a deferred constraint trigger in drizzle/0001_kid_has_manager.sql.

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// Auth.js (@auth/drizzle-adapter) tables. Property names and column types
// match the adapter's DefaultPostgresSchema so #4 can pass them straight to
// DrizzleAdapter(db, { usersTable, accountsTable, sessionsTable }). Only Google
// OAuth + database sessions are planned, so verificationToken (email) and
// authenticator (WebAuthn) tables are deliberately omitted.

export const users = pgTable("users", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("email_verified", { mode: "date" }),
  image: text("image"),
});

export const accounts = pgTable(
  "accounts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<"oauth" | "oidc" | "email" | "webauthn">().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

/**
 * adult: signs in with Google (has a userId). kid: no login, managed by one
 * or more adults through `kidManagers`. The kind decides which columns and
 * roles are legal, so there is no separate "is managed" flag to drift.
 */
export const memberKind = pgEnum("member_kind", ["adult", "kid"]);
export type MemberKind = (typeof memberKind.enumValues)[number];

/**
 * `createdByMemberId` is the family's creator (#50), the one adult who may remove members. It is a
 * member, not a user: the composite FK makes it an adult in this very family, and, with no
 * ON DELETE action, deleting that member's row fails unless creatorship moved first, so a leave
 * can't forget the handoff. It is null only between the family's insert and its first member's
 * (createFamilyWithOwner fills it in the same transaction) or for a family with no adult left.
 */
export const families = pgTable(
  "families",
  {
    id: uuid("id").$type<FamilyId>().primaryKey().defaultRandom(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    createdByMemberId: uuid("created_by_member_id").$type<MemberId>(),
    creatorKind: memberKind("creator_kind")
      .$type<"adult">()
      .notNull()
      .generatedAlwaysAs(sql`'adult'::member_kind`),
  },
  (t): PgTableExtraConfigValue[] => [
    check("families_name_length", sql`char_length(btrim(${t.name})) between 1 and 80`),
    foreignKey({
      name: "families_creator_fk",
      columns: [t.createdByMemberId, t.id, t.creatorKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }),
  ],
);

export const members = pgTable(
  "members",
  {
    id: uuid("id").$type<MemberId>().primaryKey().defaultRandom(),
    familyId: uuid("family_id")
      .$type<FamilyId>()
      .notNull()
      .references((): AnyPgColumn => families.id, { onDelete: "cascade" }),
    kind: memberKind("kind").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // An adult is exactly a signed-in user; a kid never is.
    check("members_kind_matches_user", sql`(${t.kind} = 'adult') = (${t.userId} is not null)`),
    check(
      "members_display_name_length",
      sql`char_length(btrim(${t.displayName})) between 1 and 80`,
    ),
    unique("members_family_user_unique").on(t.familyId, t.userId),
    // Targets for composite FKs: "this member, in this family, of this kind".
    unique("members_id_family_unique").on(t.id, t.familyId),
    unique("members_id_family_kind_unique").on(t.id, t.familyId, t.kind),
  ],
);

/**
 * Which adults manage which kid (one or more per kid). Both FKs carry the
 * family and a fixed kind, so a manager is always an adult in the kid's family
 * and an adult can never be "managed". Deleting either side removes the link;
 * deleting a kid's last manager is rejected by the kid_has_manager trigger.
 */
export const kidManagers = pgTable(
  "kid_managers",
  {
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    kidMemberId: uuid("kid_member_id").$type<MemberId>().notNull(),
    managerMemberId: uuid("manager_member_id").$type<MemberId>().notNull(),
    kidKind: memberKind("kid_kind")
      .$type<"kid">()
      .notNull()
      .generatedAlwaysAs(sql`'kid'::member_kind`),
    managerKind: memberKind("manager_kind")
      .$type<"adult">()
      .notNull()
      .generatedAlwaysAs(sql`'adult'::member_kind`),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.kidMemberId, t.managerMemberId] }),
    foreignKey({
      name: "kid_managers_kid_fk",
      columns: [t.kidMemberId, t.familyId, t.kidKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }).onDelete("cascade"),
    foreignKey({
      name: "kid_managers_manager_fk",
      columns: [t.managerMemberId, t.familyId, t.managerKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }).onDelete("cascade"),
    index("kid_managers_manager_idx").on(t.managerMemberId),
  ],
);

/** One wishlist per member (adult or kid). */
export const lists = pgTable(
  "lists",
  {
    id: uuid("id").$type<ListId>().primaryKey().defaultRandom(),
    memberId: uuid("member_id").$type<MemberId>().notNull(),
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("lists_member_unique").on(t.memberId),
    unique("lists_id_member_family_unique").on(t.id, t.memberId, t.familyId),
    foreignKey({
      name: "lists_member_fk",
      columns: [t.memberId, t.familyId],
      foreignColumns: [members.id, members.familyId],
    }).onDelete("cascade"),
  ],
);

/**
 * `ownerMemberId` and `familyId` are copies of the list's, pinned by the
 * composite FK, so a claim can check "not your own item" and "same family"
 * without a join.
 */
export const items = pgTable(
  "items",
  {
    id: uuid("id").$type<ItemId>().primaryKey().defaultRandom(),
    listId: uuid("list_id").$type<ListId>().notNull(),
    ownerMemberId: uuid("owner_member_id").$type<MemberId>().notNull(),
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    title: text("title").notNull(),
    /** The product link. Null for a wish with no link, like "Socks" (#90). */
    url: text("url"),
    priceCents: integer("price_cents"),
    note: text("note"),
    /** A picture of the product, linked (never stored): filled in from the page or by hand (#51). */
    imageUrl: text("image_url"),
    // The owner (or a kid's manager) flags the wishes they want most. A list shows these first.
    priority: boolean("priority").notNull().default(false),
    createdAt: createdAt(),
    // Insertion order, which is the order a list shows. createdAt can't carry that: now() is the
    // transaction's start time, so items added together share it. The database hands this out.
    seq: bigint("seq", { mode: "number" }).generatedByDefaultAsIdentity().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    foreignKey({
      name: "items_list_fk",
      columns: [t.listId, t.ownerMemberId, t.familyId],
      foreignColumns: [lists.id, lists.memberId, lists.familyId],
    }).onDelete("cascade"),
    unique("items_id_owner_family_unique").on(t.id, t.ownerMemberId, t.familyId),
    index("items_list_idx").on(t.listId),
    // Backstops for #7's itemInput validation, not a replacement for it.
    check("items_title_length", sql`char_length(btrim(${t.title})) between 1 and 120`),
    check(
      "items_url_http",
      sql`${t.url} is null or (${t.url} ~* '^https?://' and char_length(${t.url}) <= 2048)`,
    ),
    check("items_price_nonnegative", sql`${t.priceCents} >= 0`),
    check("items_note_length", sql`char_length(${t.note}) <= 500`),
    check(
      "items_image_url_http",
      sql`${t.imageUrl} ~* '^https?://' and char_length(${t.imageUrl}) <= 2048`,
    ),
  ],
);

/**
 * At most one claim per item (`claims_item_unique`), which is what makes
 * double-claims impossible even under concurrency. The claimer is an adult
 * in the item's family and never the item's owner. A parent may claim on
 * their kid's list: the owner there is the kid, not the parent.
 *
 * The claimer is also the gift's organizer (#52): only they mark it bought,
 * open or close it to chip-in, or unclaim it. `boughtAt` and `chipInOpen`, like
 * the contributors in `claimContributors`, are claim data.
 */
export const claims = pgTable(
  "claims",
  {
    id: uuid("id").$type<ClaimId>().primaryKey().defaultRandom(),
    itemId: uuid("item_id").$type<ItemId>().notNull(),
    ownerMemberId: uuid("owner_member_id").$type<MemberId>().notNull(),
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    claimerMemberId: uuid("claimer_member_id").$type<MemberId>().notNull(),
    claimerKind: memberKind("claimer_kind")
      .$type<"adult">()
      .notNull()
      .generatedAlwaysAs(sql`'adult'::member_kind`),
    createdAt: createdAt(),
    /** When the organizer marked it bought; null while it is still to buy. */
    boughtAt: timestamp("bought_at", { withTimezone: true }),
    /** Other family members may chip in (join the group gift) while this is on. */
    chipInOpen: boolean("chip_in_open").notNull().default(false),
  },
  (t) => [
    unique("claims_item_unique").on(t.itemId),
    // Target for claim_contributors: "this claim, with this owner and organizer, in this family".
    unique("claims_id_family_owner_claimer_unique").on(
      t.id,
      t.familyId,
      t.ownerMemberId,
      t.claimerMemberId,
    ),
    foreignKey({
      name: "claims_item_fk",
      columns: [t.itemId, t.ownerMemberId, t.familyId],
      foreignColumns: [items.id, items.ownerMemberId, items.familyId],
    }).onDelete("cascade"),
    foreignKey({
      name: "claims_claimer_fk",
      columns: [t.claimerMemberId, t.familyId, t.claimerKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }).onDelete("cascade"),
    check("claims_not_own_item", sql`${t.claimerMemberId} <> ${t.ownerMemberId}`),
    index("claims_owner_idx").on(t.ownerMemberId),
    index("claims_claimer_idx").on(t.claimerMemberId),
  ],
);

/**
 * Who chipped in on a group gift (#52): just who is in, never an amount. A
 * member is in a claim at most once (the primary key). The composite FK copies
 * the claim's family, owner and organizer onto the row, so the checks can say
 * what a join can't: a contributor is an adult in the item's family who is
 * neither the item's owner nor the organizer. Rows go with their claim
 * (unclaim, the item or its owner deleted) and with their member (leaving or
 * being removed from the family).
 *
 * Claim data, under the same import ban as `claims`.
 */
export const claimContributors = pgTable(
  "claim_contributors",
  {
    claimId: uuid("claim_id").$type<ClaimId>().notNull(),
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    ownerMemberId: uuid("owner_member_id").$type<MemberId>().notNull(),
    claimerMemberId: uuid("claimer_member_id").$type<MemberId>().notNull(),
    memberId: uuid("member_id").$type<MemberId>().notNull(),
    memberKind: memberKind("member_kind")
      .$type<"adult">()
      .notNull()
      .generatedAlwaysAs(sql`'adult'::member_kind`),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.claimId, t.memberId] }),
    foreignKey({
      name: "claim_contributors_claim_fk",
      columns: [t.claimId, t.familyId, t.ownerMemberId, t.claimerMemberId],
      foreignColumns: [claims.id, claims.familyId, claims.ownerMemberId, claims.claimerMemberId],
    }).onDelete("cascade"),
    foreignKey({
      name: "claim_contributors_member_fk",
      columns: [t.memberId, t.familyId, t.memberKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }).onDelete("cascade"),
    check("claim_contributors_not_owner", sql`${t.memberId} <> ${t.ownerMemberId}`),
    check("claim_contributors_not_organizer", sql`${t.memberId} <> ${t.claimerMemberId}`),
    index("claim_contributors_member_idx").on(t.memberId),
  ],
);

/**
 * Family invite links (`/join/[token]`). "Reset link" revokes the active
 * invite and creates a new one; at most one unrevoked invite per family. The
 * creator is an adult in the family; deleting them deletes their invites, so
 * a departed member's link stops working.
 */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").$type<InviteId>().primaryKey().defaultRandom(),
    familyId: uuid("family_id")
      .$type<FamilyId>()
      .notNull()
      .references(() => families.id, { onDelete: "cascade" }),
    token: text("token").$type<InviteToken>().notNull().$defaultFn(newInviteToken),
    createdByMemberId: uuid("created_by_member_id").$type<MemberId>().notNull(),
    creatorKind: memberKind("creator_kind")
      .$type<"adult">()
      .notNull()
      .generatedAlwaysAs(sql`'adult'::member_kind`),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    unique("invites_token_unique").on(t.token),
    check("invites_token_format", sql`${t.token} ~ '^[A-Za-z0-9_-]{43}$'`),
    foreignKey({
      name: "invites_creator_fk",
      columns: [t.createdByMemberId, t.familyId, t.creatorKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }).onDelete("cascade"),
    uniqueIndex("invites_one_active_per_family")
      .on(t.familyId)
      .where(sql`${t.revokedAt} is null`),
  ],
);

/**
 * The link preview's rate limit (#51): one fixed-window counter per user, shared by every server
 * instance. The window moves on in place, so there are no old windows to clean up, and the row
 * goes with its user.
 */
export const linkPreviewCounters = pgTable(
  "link_preview_counters",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull(),
  },
  (t) => [check("link_preview_counters_hits_positive", sql`${t.hits} > 0`)],
);

/**
 * Bulk import's rate limit (#59): the same fixed-window counter as link_preview_counters, counted
 * separately, so importing a batch never eats into single-link autofill or the other way round.
 */
export const linkImportCounters = pgTable(
  "link_import_counters",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull(),
  },
  (t) => [check("link_import_counters_hits_positive", sql`${t.hits} > 0`)],
);

export const DRAFT_LOOKUPS = ["pending", "filled", "nothing"] as const;
/** Where a draft's link lookup stands: not looked up yet, or what the lookup found. */
export type DraftLookup = (typeof DRAFT_LOOKUPS)[number];

/**
 * Wishes imported from pasted links (#59) that nobody has approved yet. They sit on the list they
 * were imported to, out of sight of the family (nothing outside the import screen reads this
 * table), until one of the list's editors approves each into `items` or discards it. A row goes
 * when it is approved or discarded, or with its list. One draft per link per list.
 *
 * `ownerMemberId` and `familyId` are copies of the list's, pinned by the composite FK as on
 * `items`, so the row carries its family like every family table: drafts are ordinary writes
 * under the family lock (src/family/lock.ts), and its test guard checks each write against it.
 *
 * `lookup` is 'pending' from the import until a lookup takes the draft: taking it sets 'nothing'
 * first, so a link is fetched at most once, then 'filled' with what the page said.
 */
export const wishDrafts = pgTable(
  "wish_drafts",
  {
    id: uuid("id").$type<DraftId>().primaryKey().defaultRandom(),
    listId: uuid("list_id").$type<ListId>().notNull(),
    ownerMemberId: uuid("owner_member_id").$type<MemberId>().notNull(),
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    url: text("url").notNull(),
    title: text("title"),
    priceCents: integer("price_cents"),
    imageUrl: text("image_url"),
    lookup: text("lookup").$type<DraftLookup>().notNull().default("pending"),
    createdAt: createdAt(),
    /** Paste order, across imports. */
    seq: bigint("seq", { mode: "number" }).generatedByDefaultAsIdentity().notNull(),
  },
  (t) => [
    foreignKey({
      name: "wish_drafts_list_fk",
      columns: [t.listId, t.ownerMemberId, t.familyId],
      foreignColumns: [lists.id, lists.memberId, lists.familyId],
    }).onDelete("cascade"),
    unique("wish_drafts_list_url_unique").on(t.listId, t.url),
    check("wish_drafts_url_http", sql`${t.url} ~* '^https?://' and char_length(${t.url}) <= 2048`),
    check("wish_drafts_title_length", sql`char_length(${t.title}) <= 120`),
    check("wish_drafts_price_nonnegative", sql`${t.priceCents} >= 0`),
    check(
      "wish_drafts_image_url_http",
      sql`${t.imageUrl} ~* '^https?://' and char_length(${t.imageUrl}) <= 2048`,
    ),
    check("wish_drafts_lookup", sql`${t.lookup} in ('pending', 'filled', 'nothing')`),
  ],
);

/**
 * A gift a member already bought for someone in their family that isn't on that person's list
 * (DER-90), so the rest of the family sees it is covered. Like a claim, it is never shown to its
 * recipient: the one read path is offListGiftsVisibleTo (src/db/off-list-gifts.ts), and the table
 * is under the same kind of import ban as `claims`.
 *
 * The giver is an adult in the recipient's family and never the recipient; only the giver edits or
 * deletes it (src/off-list/store.ts). A recipient may be an adult or a kid. Rows go with either
 * member (leaving, being removed, a kid removed) and with the family.
 */
export const offListGifts = pgTable(
  "off_list_gifts",
  {
    id: uuid("id").$type<OffListGiftId>().primaryKey().defaultRandom(),
    familyId: uuid("family_id").$type<FamilyId>().notNull(),
    recipientMemberId: uuid("recipient_member_id").$type<MemberId>().notNull(),
    giverMemberId: uuid("giver_member_id").$type<MemberId>().notNull(),
    giverKind: memberKind("giver_kind")
      .$type<"adult">()
      .notNull()
      .generatedAlwaysAs(sql`'adult'::member_kind`),
    title: text("title").notNull(),
    note: text("note"),
    url: text("url"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    foreignKey({
      name: "off_list_gifts_recipient_fk",
      columns: [t.recipientMemberId, t.familyId],
      foreignColumns: [members.id, members.familyId],
    }).onDelete("cascade"),
    foreignKey({
      name: "off_list_gifts_giver_fk",
      columns: [t.giverMemberId, t.familyId, t.giverKind],
      foreignColumns: [members.id, members.familyId, members.kind],
    }).onDelete("cascade"),
    check("off_list_gifts_not_own", sql`${t.giverMemberId} <> ${t.recipientMemberId}`),
    check("off_list_gifts_title_length", sql`char_length(btrim(${t.title})) between 1 and 120`),
    check("off_list_gifts_note_length", sql`char_length(${t.note}) <= 500`),
    check(
      "off_list_gifts_url_http",
      sql`${t.url} ~* '^https?://' and char_length(${t.url}) <= 2048`,
    ),
    index("off_list_gifts_recipient_idx").on(t.recipientMemberId),
    index("off_list_gifts_giver_idx").on(t.giverMemberId),
  ],
);

/**
 * People who asked to start a family once the cap was full (src/family/cap.ts). A row is written
 * only by createFamilyWithOwner, under the cap lock; `approvedAt` is set by `pnpm waitlist
 * --approve`, and lets that user create a family whatever the count. The row is deleted when its
 * user creates or joins a family, so an approval admits one family, and when they leave, are
 * removed from or delete one (src/family/store.ts); it also goes with its user.
 */
export const waitlistEntries = pgTable("waitlist_entries", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});
