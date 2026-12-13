CREATE TYPE "public"."invite_status" AS ENUM('pending', 'accepted', 'declined', 'revoked', 'expired');--> statement-breakpoint
CREATE TABLE "list_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"invited_by_user_id" uuid,
	"invited_email" varchar(254) NOT NULL,
	"role" "list_user_role" DEFAULT 'editor' NOT NULL,
	"invite_token_hash" varchar(64) NOT NULL,
	"invite_token_expires_at" timestamp with time zone NOT NULL,
	"invite_status" "invite_status" DEFAULT 'pending' NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_invites_invite_token_hash_unique" UNIQUE("invite_token_hash"),
	CONSTRAINT "list_invites_invite_status_not_expired_check" CHECK ("list_invites"."invite_status" <> 'expired')
);--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_accepted_by_user_id_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_list_invites_list_status" ON "list_invites" USING btree ("list_id","invite_status");--> statement-breakpoint
CREATE INDEX "idx_list_invites_invited_email" ON "list_invites" USING btree ("invited_email");--> statement-breakpoint
CREATE INDEX "list_invites_invited_by_user_id_idx" ON "list_invites" USING btree ("invited_by_user_id");--> statement-breakpoint
CREATE INDEX "list_invites_accepted_by_user_id_idx" ON "list_invites" USING btree ("accepted_by_user_id");
