CREATE TABLE "list_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"quantity_desired" smallint DEFAULT 1 NOT NULL,
	"sort_order" integer,
	"creator_note" text,
	"custom_name" varchar(300),
	"custom_url" varchar(2048),
	"added_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_items_list_id_item_id_unique" UNIQUE("list_id","item_id"),
	CONSTRAINT "quantity_desired_range_check" CHECK ("list_items"."quantity_desired" BETWEEN 1 AND 100),
	CONSTRAINT "sort_order_non_negative_check" CHECK ("list_items"."sort_order" IS NULL OR "list_items"."sort_order" >= 0),
	CONSTRAINT "custom_name_non_empty_check" CHECK (char_length("list_items"."custom_name") >= 1),
	CONSTRAINT "custom_url_non_empty_check" CHECK (char_length("list_items"."custom_url") >= 1),
	CONSTRAINT "custom_url_https_check" CHECK ("list_items"."custom_url" LIKE 'https://%')
);--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "list_items_item_id_idx" ON "list_items" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "list_items_added_by_user_id_idx" ON "list_items" USING btree ("added_by_user_id");
