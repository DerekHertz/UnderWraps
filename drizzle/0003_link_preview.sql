CREATE TABLE "link_preview_counters" (
	"user_id" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"hits" integer NOT NULL,
	CONSTRAINT "link_preview_counters_hits_positive" CHECK ("link_preview_counters"."hits" > 0)
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "link_preview_counters" ADD CONSTRAINT "link_preview_counters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_image_url_http" CHECK ("items"."image_url" ~* '^https?://' and char_length("items"."image_url") <= 2048);