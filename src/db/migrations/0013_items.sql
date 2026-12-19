CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(300) NOT NULL,
	"description" text,
	"gtin" char(14),
	"image_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "name_non_empty_check" CHECK (char_length("items"."name") >= 1),
	CONSTRAINT "gtin_digits_check" CHECK ("items"."gtin" ~ '^[0-9]{14}$')
);--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_image_id_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "items_image_id_idx" ON "items" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "items_created_by_user_id_idx" ON "items" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "items_gtin_unique_idx" ON "items" USING btree ("gtin") WHERE "items"."gtin" is not null;--> statement-breakpoint
CREATE INDEX "items_name_trgm_idx" ON "items" USING gin (immutable_unaccent("name") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "items_description_trgm_idx" ON "items" USING gin (immutable_unaccent("description") gin_trgm_ops);
