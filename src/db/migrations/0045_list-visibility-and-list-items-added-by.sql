CREATE TYPE "public"."list_visibility" AS ENUM('public', 'private');--> statement-breakpoint
ALTER TABLE "list_items" ADD COLUMN "added_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "visibility" "list_visibility" DEFAULT 'private' NOT NULL;--> statement-breakpoint
UPDATE "lists" SET "visibility" = 'public';--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "list_items" SET "added_by_user_id" = "items"."created_by_user_id"
FROM "items", "list_users"
WHERE "items"."id" = "list_items"."item_id"
  AND "list_users"."list_id" = "list_items"."list_id"
  AND "list_users"."user_id" = "items"."created_by_user_id"
  AND "list_users"."role" IN ('owner', 'editor');--> statement-breakpoint
CREATE INDEX "list_items_added_by_user_id_idx" ON "list_items" USING btree ("added_by_user_id");