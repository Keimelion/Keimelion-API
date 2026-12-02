CREATE TABLE "affiliate_clicks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_source_id" uuid,
	"shop_id" uuid,
	"is_affiliated" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "affiliate_clicks" ADD CONSTRAINT "affiliate_clicks_item_source_id_item_sources_id_fk" FOREIGN KEY ("item_source_id") REFERENCES "public"."item_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_clicks" ADD CONSTRAINT "affiliate_clicks_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_clicks_item_source_id_idx" ON "affiliate_clicks" USING btree ("item_source_id");--> statement-breakpoint
CREATE INDEX "affiliate_clicks_shop_id_idx" ON "affiliate_clicks" USING btree ("shop_id");