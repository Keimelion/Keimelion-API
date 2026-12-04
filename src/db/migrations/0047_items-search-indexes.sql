CREATE INDEX "item_categories_category_id_idx" ON "item_categories" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "items_name_trgm_idx" ON "items" USING gin (immutable_unaccent("name") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "items_description_trgm_idx" ON "items" USING gin (immutable_unaccent("description") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "shops_name_trgm_idx" ON "shops" USING gin (immutable_unaccent("name") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "tags_name_trgm_idx" ON "tags" USING gin (immutable_unaccent("name") gin_trgm_ops);