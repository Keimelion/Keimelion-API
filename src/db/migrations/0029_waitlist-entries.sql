CREATE TABLE "waitlist_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"locale" "locale" NOT NULL,
	"consent_given_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirmation_token_hash" varchar(64),
	"confirmation_token_expires_at" timestamp with time zone,
	"confirmation_sent_at" timestamp with time zone,
	"unsubscribe_token_hash" varchar(64),
	"launch_email_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_entries_email_locale_unique" UNIQUE("email","locale"),
	CONSTRAINT "waitlist_entries_confirmation_token_hash_unique" UNIQUE("confirmation_token_hash"),
	CONSTRAINT "waitlist_entries_unsubscribe_token_hash_unique" UNIQUE("unsubscribe_token_hash")
);--> statement-breakpoint
CREATE INDEX "waitlist_entries_unconfirmed_expires_at_idx" ON "waitlist_entries" USING btree ("confirmation_token_expires_at") WHERE "waitlist_entries"."confirmed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "waitlist_entries_launch_email_sent_at_idx" ON "waitlist_entries" USING btree ("launch_email_sent_at") WHERE "waitlist_entries"."launch_email_sent_at" IS NOT NULL;
