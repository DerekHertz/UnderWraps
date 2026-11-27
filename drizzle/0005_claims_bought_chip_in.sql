ALTER TABLE "claims" ADD COLUMN "bought_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "chip_in_open" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_id_family_owner_claimer_unique" UNIQUE("id","family_id","owner_member_id","claimer_member_id");