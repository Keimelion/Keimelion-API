ALTER TYPE "public"."user_role" ADD VALUE 'creator' BEFORE 'moderator';--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "is_inspiration" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "personal_note" text;