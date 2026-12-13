CREATE TYPE "public"."list_user_role" AS ENUM('owner', 'editor', 'viewer');--> statement-breakpoint
CREATE TABLE "list_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "list_user_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "list_users" ADD CONSTRAINT "list_users_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_users" ADD CONSTRAINT "list_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_list_user" ON "list_users" USING btree ("list_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_active_editor" ON "list_users" USING btree ("list_id") WHERE "list_users"."role" = 'editor';--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_owner" ON "list_users" USING btree ("list_id") WHERE "list_users"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "idx_list_users_user_role" ON "list_users" USING btree ("user_id","role");--> statement-breakpoint
CREATE INDEX "idx_list_users_list_role" ON "list_users" USING btree ("list_id","role");
