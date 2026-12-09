CREATE TABLE "item_trending_scores" (
	"item_id" uuid PRIMARY KEY NOT NULL,
	"score" integer NOT NULL,
	"reservations_7d" integer NOT NULL,
	"reservations_30d" integer NOT NULL,
	"list_adds_7d" integer NOT NULL,
	"list_adds_30d" integer NOT NULL,
	"computed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "score_positive_check" CHECK ("item_trending_scores"."score" >= 1),
	CONSTRAINT "reservations_7d_non_negative_check" CHECK ("item_trending_scores"."reservations_7d" >= 0),
	CONSTRAINT "reservations_30d_non_negative_check" CHECK ("item_trending_scores"."reservations_30d" >= 0),
	CONSTRAINT "list_adds_7d_non_negative_check" CHECK ("item_trending_scores"."list_adds_7d" >= 0),
	CONSTRAINT "list_adds_30d_non_negative_check" CHECK ("item_trending_scores"."list_adds_30d" >= 0)
);
--> statement-breakpoint
ALTER TABLE "item_trending_scores" ADD CONSTRAINT "item_trending_scores_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_trending_scores_score_idx" ON "item_trending_scores" USING btree ("score" DESC NULLS LAST);