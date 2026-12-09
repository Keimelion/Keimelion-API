ALTER TABLE "list_items" DROP CONSTRAINT "quantity_reserved_total_non_negative_check";--> statement-breakpoint
ALTER TABLE "list_items" DROP COLUMN "quantity_reserved_total";--> statement-breakpoint
ALTER TABLE "list_items" DROP COLUMN "item_status";--> statement-breakpoint
DROP TYPE "public"."item_status";