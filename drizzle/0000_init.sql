CREATE TYPE "public"."member_kind" AS ENUM('adult', 'kid');--> statement-breakpoint
CREATE TABLE "accounts" (
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"owner_member_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"claimer_member_id" uuid NOT NULL,
	"claimer_kind" "member_kind" GENERATED ALWAYS AS ('adult'::member_kind) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claims_item_unique" UNIQUE("item_id"),
	CONSTRAINT "claims_not_own_item" CHECK ("claims"."claimer_member_id" <> "claims"."owner_member_id")
);
--> statement-breakpoint
CREATE TABLE "families" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "families_name_length" CHECK (char_length(btrim("families"."name")) between 1 and 80)
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"token" text NOT NULL,
	"created_by_member_id" uuid NOT NULL,
	"creator_kind" "member_kind" GENERATED ALWAYS AS ('adult'::member_kind) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "invites_token_unique" UNIQUE("token"),
	CONSTRAINT "invites_token_format" CHECK ("invites"."token" ~ '^[A-Za-z0-9_-]{43}$')
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"owner_member_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"price_cents" integer,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_id_owner_family_unique" UNIQUE("id","owner_member_id","family_id"),
	CONSTRAINT "items_title_length" CHECK (char_length(btrim("items"."title")) between 1 and 120),
	CONSTRAINT "items_url_http" CHECK ("items"."url" ~* '^https?://' and char_length("items"."url") <= 2048),
	CONSTRAINT "items_price_nonnegative" CHECK ("items"."price_cents" >= 0),
	CONSTRAINT "items_note_length" CHECK (char_length("items"."note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "kid_managers" (
	"family_id" uuid NOT NULL,
	"kid_member_id" uuid NOT NULL,
	"manager_member_id" uuid NOT NULL,
	"kid_kind" "member_kind" GENERATED ALWAYS AS ('kid'::member_kind) STORED NOT NULL,
	"manager_kind" "member_kind" GENERATED ALWAYS AS ('adult'::member_kind) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kid_managers_kid_member_id_manager_member_id_pk" PRIMARY KEY("kid_member_id","manager_member_id")
);
--> statement-breakpoint
CREATE TABLE "lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lists_member_unique" UNIQUE("member_id"),
	CONSTRAINT "lists_id_member_family_unique" UNIQUE("id","member_id","family_id")
);
--> statement-breakpoint
CREATE TABLE "members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"kind" "member_kind" NOT NULL,
	"user_id" text,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "members_family_user_unique" UNIQUE("family_id","user_id"),
	CONSTRAINT "members_id_family_unique" UNIQUE("id","family_id"),
	CONSTRAINT "members_id_family_kind_unique" UNIQUE("id","family_id","kind"),
	CONSTRAINT "members_kind_matches_user" CHECK (("members"."kind" = 'adult') = ("members"."user_id" is not null)),
	CONSTRAINT "members_display_name_length" CHECK (char_length(btrim("members"."display_name")) between 1 and 80)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"email" text,
	"email_verified" timestamp,
	"image" text,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_item_fk" FOREIGN KEY ("item_id","owner_member_id","family_id") REFERENCES "public"."items"("id","owner_member_id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_claimer_fk" FOREIGN KEY ("claimer_member_id","family_id","claimer_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_creator_fk" FOREIGN KEY ("created_by_member_id","family_id","creator_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_list_fk" FOREIGN KEY ("list_id","owner_member_id","family_id") REFERENCES "public"."lists"("id","member_id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kid_managers" ADD CONSTRAINT "kid_managers_kid_fk" FOREIGN KEY ("kid_member_id","family_id","kid_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kid_managers" ADD CONSTRAINT "kid_managers_manager_fk" FOREIGN KEY ("manager_member_id","family_id","manager_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_member_fk" FOREIGN KEY ("member_id","family_id") REFERENCES "public"."members"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claims_owner_idx" ON "claims" USING btree ("owner_member_id");--> statement-breakpoint
CREATE INDEX "claims_claimer_idx" ON "claims" USING btree ("claimer_member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invites_one_active_per_family" ON "invites" USING btree ("family_id") WHERE "invites"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "items_list_idx" ON "items" USING btree ("list_id");--> statement-breakpoint
CREATE INDEX "kid_managers_manager_idx" ON "kid_managers" USING btree ("manager_member_id");