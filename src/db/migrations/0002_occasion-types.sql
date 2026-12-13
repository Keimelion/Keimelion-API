CREATE TABLE "occasion_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(60) NOT NULL,
	"emoji" varchar(10),
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "occasion_types_slug_unique" UNIQUE("slug"),
	CONSTRAINT "slug_slug_check" CHECK ("occasion_types"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "sort_order_non_negative_check" CHECK ("occasion_types"."sort_order" >= 0)
);
