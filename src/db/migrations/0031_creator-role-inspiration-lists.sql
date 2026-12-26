ALTER TYPE "public"."user_role" ADD VALUE 'creator' BEFORE 'moderator';--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "is_inspiration" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "personal_note" text;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "language" "locale";--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_inspiration_language_check" CHECK ("lists"."is_inspiration" = false OR "lists"."language" IS NOT NULL);