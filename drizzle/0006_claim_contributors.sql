CREATE TABLE "claim_contributors" (
	"claim_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"owner_member_id" uuid NOT NULL,
	"claimer_member_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"member_kind" "member_kind" GENERATED ALWAYS AS ('adult'::member_kind) STORED NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claim_contributors_claim_id_member_id_pk" PRIMARY KEY("claim_id","member_id"),
	CONSTRAINT "claim_contributors_not_owner" CHECK ("claim_contributors"."member_id" <> "claim_contributors"."owner_member_id"),
	CONSTRAINT "claim_contributors_not_organizer" CHECK ("claim_contributors"."member_id" <> "claim_contributors"."claimer_member_id")
);
--> statement-breakpoint
ALTER TABLE "claim_contributors" ADD CONSTRAINT "claim_contributors_claim_fk" FOREIGN KEY ("claim_id","family_id","owner_member_id","claimer_member_id") REFERENCES "public"."claims"("id","family_id","owner_member_id","claimer_member_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_contributors" ADD CONSTRAINT "claim_contributors_member_fk" FOREIGN KEY ("member_id","family_id","member_kind") REFERENCES "public"."members"("id","family_id","kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_contributors_member_idx" ON "claim_contributors" USING btree ("member_id");