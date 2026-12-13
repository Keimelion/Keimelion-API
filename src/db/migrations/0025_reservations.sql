CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_item_id" uuid NOT NULL,
	"user_id" uuid,
	"reserver_name" varchar(100),
	"reserver_email" varchar(254),
	"anonymous_token_hash" varchar(64),
	"reserver_locale" "locale",
	"quantity_booked" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservations_list_item_id_user_id_unique" UNIQUE("list_item_id","user_id"),
	CONSTRAINT "quantity_booked_positive_check" CHECK ("reservations"."quantity_booked" >= 1),
	CONSTRAINT "reservations_reserver_identity_check" CHECK ("reservations"."user_id" IS NOT NULL OR "reservations"."reserver_name" IS NOT NULL)
);--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_list_item_id_list_items_id_fk" FOREIGN KEY ("list_item_id") REFERENCES "public"."list_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reservations_anonymous_token_hash_unique" ON "reservations" USING btree ("anonymous_token_hash");--> statement-breakpoint
CREATE INDEX "reservations_user_id_idx" ON "reservations" USING btree ("user_id");
