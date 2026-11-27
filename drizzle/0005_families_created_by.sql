ALTER TABLE "families" ADD COLUMN "created_by_member_id" uuid;--> statement-breakpoint
ALTER TABLE "families" ADD COLUMN "creator_kind" "member_kind" GENERATED ALWAYS AS ('adult'::member_kind) STORED NOT NULL;--> statement-breakpoint
ALTER TABLE "families" ADD CONSTRAINT "families_creator_fk" FOREIGN KEY ("created_by_member_id","id","creator_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Families created before #50 have no recorded creator. Give each the adult who has been in it
-- longest (created_at, then id), which is who created it unless they have since left. A family
-- with no adult stays null.
UPDATE "families" SET "created_by_member_id" = "first"."id" FROM (SELECT DISTINCT ON ("family_id") "family_id", "id" FROM "members" WHERE "kind" = 'adult' ORDER BY "family_id", "created_at", "id") AS "first" WHERE "families"."id" = "first"."family_id";
