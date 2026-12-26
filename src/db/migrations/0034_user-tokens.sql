CREATE TYPE "public"."user_token_type" AS ENUM('email_verification', 'password_reset');--> statement-breakpoint
CREATE TABLE "user_tokens" (
	"user_id" uuid NOT NULL,
	"type" "user_token_type" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_tokens_user_id_type_pk" PRIMARY KEY("user_id","type"),
	CONSTRAINT "user_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_email_verify_token_hash_unique";--> statement-breakpoint
DROP INDEX "users_password_reset_token_hash_idx";--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_tokens_expires_at_idx" ON "user_tokens" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "first_name";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "last_name";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "email_verify_token_hash";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "email_verify_token_expires_at";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "password_reset_token_hash";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "password_reset_token_expires_at";