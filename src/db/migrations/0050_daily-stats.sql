CREATE TABLE "daily_stats" (
	"date" date PRIMARY KEY NOT NULL,
	"new_users" integer NOT NULL,
	"active_users" integer NOT NULL,
	"items_created" integer NOT NULL,
	"reservations_created" integer NOT NULL,
	"lists_created" integer NOT NULL,
	"list_items_added" integer NOT NULL,
	"computed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "new_users_non_negative_check" CHECK ("daily_stats"."new_users" >= 0),
	CONSTRAINT "active_users_non_negative_check" CHECK ("daily_stats"."active_users" >= 0),
	CONSTRAINT "items_created_non_negative_check" CHECK ("daily_stats"."items_created" >= 0),
	CONSTRAINT "reservations_created_non_negative_check" CHECK ("daily_stats"."reservations_created" >= 0),
	CONSTRAINT "lists_created_non_negative_check" CHECK ("daily_stats"."lists_created" >= 0),
	CONSTRAINT "list_items_added_non_negative_check" CHECK ("daily_stats"."list_items_added" >= 0)
);
