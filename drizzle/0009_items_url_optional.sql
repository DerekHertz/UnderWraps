ALTER TABLE "items" DROP CONSTRAINT "items_url_http";--> statement-breakpoint
ALTER TABLE "items" ALTER COLUMN "url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_url_http" CHECK ("items"."url" is null or ("items"."url" ~* '^https?://' and char_length("items"."url") <= 2048));