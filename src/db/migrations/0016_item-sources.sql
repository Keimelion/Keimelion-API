CREATE TABLE "item_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"shop_id" uuid,
	"source_url" text,
	"original_url" text,
	"affiliate_url" text,
	"created_by_user_id" uuid,
	"price" numeric(10, 2),
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_non_negative_check" CHECK ("item_sources"."price" IS NULL OR "item_sources"."price" >= 0)
);--> statement-breakpoint
ALTER TABLE "item_sources" ADD CONSTRAINT "item_sources_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_sources" ADD CONSTRAINT "item_sources_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_sources" ADD CONSTRAINT "item_sources_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_sources" ADD CONSTRAINT "item_sources_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "item_sources_item_id_idx" ON "item_sources" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "item_sources_shop_id_idx" ON "item_sources" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "item_sources_created_by_user_id_idx" ON "item_sources" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "item_sources_pending_affiliate_url_idx" ON "item_sources" USING btree ("shop_id","id") WHERE "item_sources"."affiliate_url" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "item_sources_item_shop_unique_idx" ON "item_sources" USING btree ("item_id","shop_id") WHERE "item_sources"."shop_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "item_sources_source_url_hash_unique_idx" ON "item_sources" USING btree (md5("source_url")) WHERE "item_sources"."source_url" is not null;
