CREATE TABLE "off_list_gifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"recipient_member_id" uuid NOT NULL,
	"giver_member_id" uuid NOT NULL,
	"giver_kind" "member_kind" GENERATED ALWAYS AS ('adult'::member_kind) STORED NOT NULL,
	"title" text NOT NULL,
	"note" text,
	"url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "off_list_gifts_not_own" CHECK ("off_list_gifts"."giver_member_id" <> "off_list_gifts"."recipient_member_id"),
	CONSTRAINT "off_list_gifts_title_length" CHECK (char_length(btrim("off_list_gifts"."title")) between 1 and 120),
	CONSTRAINT "off_list_gifts_note_length" CHECK (char_length("off_list_gifts"."note") <= 500),
	CONSTRAINT "off_list_gifts_url_http" CHECK ("off_list_gifts"."url" ~* '^https?://' and char_length("off_list_gifts"."url") <= 2048)
);
--> statement-breakpoint
ALTER TABLE "off_list_gifts" ADD CONSTRAINT "off_list_gifts_recipient_fk" FOREIGN KEY ("recipient_member_id","family_id") REFERENCES "public"."members"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "off_list_gifts" ADD CONSTRAINT "off_list_gifts_giver_fk" FOREIGN KEY ("giver_member_id","family_id","giver_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "off_list_gifts_recipient_idx" ON "off_list_gifts" USING btree ("recipient_member_id");--> statement-breakpoint
CREATE INDEX "off_list_gifts_giver_idx" ON "off_list_gifts" USING btree ("giver_member_id");