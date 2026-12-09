DELETE FROM "lists" WHERE "deleted_at" IS NOT NULL OR "list_status" = 'deleted';--> statement-breakpoint
ALTER TABLE "lists" DROP COLUMN "list_status";--> statement-breakpoint
ALTER TABLE "lists" DROP COLUMN "deleted_at";--> statement-breakpoint
DROP TYPE "public"."list_status";