CREATE TABLE "shops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(60) NOT NULL,
	"name" varchar(120) NOT NULL,
	"domain" varchar(253),
	"logo_url" text,
	"is_affiliated" boolean DEFAULT false NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shops_slug_unique" UNIQUE("slug"),
	CONSTRAINT "slug_slug_check" CHECK ("shops"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "name_non_empty_check" CHECK (char_length("shops"."name") >= 1),
	CONSTRAINT "sort_order_non_negative_check" CHECK ("shops"."sort_order" >= 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX "shops_domain_unique_idx" ON "shops" USING btree ("domain") WHERE "shops"."domain" is not null;--> statement-breakpoint
CREATE INDEX "shops_sort_order_idx" ON "shops" USING btree ("sort_order");--> statement-breakpoint
CREATE INDEX "shops_name_trgm_idx" ON "shops" USING gin (immutable_unaccent("name") gin_trgm_ops);
