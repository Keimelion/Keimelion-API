ALTER TABLE "users" ADD COLUMN "pending_email" varchar(254);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_change_token_hash" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_change_token_expires_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "users_pending_email_lower_unique" ON "users" USING btree (lower("pending_email")) WHERE "users"."pending_email" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_change_token_hash_idx" ON "users" USING btree ("email_change_token_hash");