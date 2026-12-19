CREATE TYPE "public"."deletion_reason" AS ENUM('soft_delete_grace', 'inactive_24mo', 'user_request');--> statement-breakpoint
CREATE TABLE "user_deletion_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"email" varchar(254) NOT NULL,
	"deleted_at" timestamp with time zone,
	"hard_deleted_at" timestamp with time zone,
	"reason" "deletion_reason" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_non_empty_check" CHECK (char_length("user_deletion_audit"."email") >= 1)
);--> statement-breakpoint
CREATE UNIQUE INDEX "user_deletion_audit_user_id_unique" ON "user_deletion_audit" USING btree ("user_id");
