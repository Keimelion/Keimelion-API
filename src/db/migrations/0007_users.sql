CREATE TYPE "public"."auth_provider" AS ENUM('email', 'google');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'moderator', 'admin');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('pending_deletion', 'banned', 'invited', 'unverified', 'inactive', 'active');--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"username" varchar(100),
	"first_name" varchar(50),
	"last_name" varchar(50),
	"password_hash" text,
	"auth_provider" "auth_provider" NOT NULL,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"user_status" "user_status" NOT NULL,
	"avatar_image_id" uuid,
	"cgv_accepted_at" timestamp with time zone,
	"is_marketing_opted_in" boolean DEFAULT false NOT NULL,
	"is_gift_reserved_email_opted_in" boolean DEFAULT false NOT NULL,
	"locale" "locale",
	"default_currency_code" char(3) DEFAULT 'EUR' NOT NULL,
	"email_verify_token_hash" text,
	"email_verify_token_expires_at" timestamp with time zone,
	"email_verified_at" timestamp with time zone,
	"password_reset_token_hash" text,
	"password_reset_token_expires_at" timestamp with time zone,
	"last_active_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"banned_at" timestamp with time zone,
	"ban_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_verify_token_hash_unique" UNIQUE("email_verify_token_hash")
);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_default_currency_code_currencies_code_fk" FOREIGN KEY ("default_currency_code") REFERENCES "public"."currencies"("code") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_avatar_image_id_idx" ON "users" USING btree ("avatar_image_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_password_reset_token_hash_idx" ON "users" USING btree ("password_reset_token_hash");--> statement-breakpoint
CREATE INDEX "users_user_status_idx" ON "users" USING btree ("user_status");
