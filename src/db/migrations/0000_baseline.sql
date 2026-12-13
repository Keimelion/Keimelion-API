-- Extensions and functions
CREATE EXTENSION IF NOT EXISTS unaccent;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;--> statement-breakpoint

-- Enums
-- Written by hand: "locale" is declared in src/shared/db/translations.ts, which drizzle-kit does not read.
CREATE TYPE "public"."locale" AS ENUM('fr', 'en');--> statement-breakpoint
CREATE TYPE "public"."feedback_status" AS ENUM('open', 'reviewed', 'closed');--> statement-breakpoint
CREATE TYPE "public"."item_contribution_action" AS ENUM('fill', 'admin_update');--> statement-breakpoint
CREATE TYPE "public"."invite_status" AS ENUM('pending', 'accepted', 'declined', 'revoked', 'expired');--> statement-breakpoint
CREATE TYPE "public"."list_user_role" AS ENUM('owner', 'editor', 'viewer');--> statement-breakpoint
CREATE TYPE "public"."list_visibility" AS ENUM('public', 'private');--> statement-breakpoint
CREATE TYPE "public"."report_reason" AS ENUM('harassment', 'hate_violence', 'sexual_content', 'scam_fraud', 'spam', 'illegal_content', 'privacy', 'other');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('pending', 'upheld', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."report_target_type" AS ENUM('user', 'list', 'item');--> statement-breakpoint
CREATE TYPE "public"."deletion_reason" AS ENUM('soft_delete_grace', 'inactive_24mo', 'user_request');--> statement-breakpoint
CREATE TYPE "public"."auth_provider" AS ENUM('email', 'google');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'moderator', 'admin');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('pending_deletion', 'banned', 'invited', 'unverified', 'inactive', 'active');--> statement-breakpoint

-- Reference data
CREATE TABLE "currencies" (
	"code" char(3) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"symbol" text NOT NULL,
	"decimals" smallint DEFAULT 2 NOT NULL,
	"usd_rate" numeric(18, 8) NOT NULL,
	"usd_rate_as_of" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decimals_non_negative_check" CHECK ("currencies"."decimals" >= 0),
	CONSTRAINT "usd_rate_positive_check" CHECK ("currencies"."usd_rate" > 0)
);--> statement-breakpoint
INSERT INTO "currencies" ("code", "name", "symbol", "decimals", "usd_rate") VALUES
  ('USD', 'US Dollar',          '$',   2, 1.00000000),
  ('EUR', 'Euro',                '€',   2, 0.92000000),
  ('GBP', 'British Pound',       '£',   2, 0.79000000),
  ('CHF', 'Swiss Franc',         'CHF', 2, 0.88000000),
  ('CAD', 'Canadian Dollar',     'C$',  2, 1.37000000),
  ('AUD', 'Australian Dollar',   'A$',  2, 1.52000000),
  ('JPY', 'Japanese Yen',        '¥',   0, 149.50000000);--> statement-breakpoint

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
);--> statement-breakpoint

CREATE TABLE "occasion_type_translations" (
	"occasion_type_id" uuid NOT NULL,
	"locale" "locale" NOT NULL,
	"label" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "occasion_type_translations_occasion_type_id_locale_pk" PRIMARY KEY("occasion_type_id","locale"),
	CONSTRAINT "label_non_empty_check" CHECK (char_length("occasion_type_translations"."label") >= 1)
);--> statement-breakpoint
ALTER TABLE "occasion_type_translations" ADD CONSTRAINT "occasion_type_translations_occasion_type_id_occasion_types_id_fk" FOREIGN KEY ("occasion_type_id") REFERENCES "public"."occasion_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid,
	"slug" varchar(80) NOT NULL,
	"depth" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "slug_slug_check" CHECK ("categories"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "depth_non_negative_check" CHECK ("categories"."depth" >= 0)
);--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "categories_parent_id_idx" ON "categories" USING btree ("parent_id");--> statement-breakpoint

CREATE TABLE "category_translations" (
	"category_id" uuid NOT NULL,
	"locale" "locale" NOT NULL,
	"name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_translations_category_id_locale_pk" PRIMARY KEY("category_id","locale"),
	CONSTRAINT "name_non_empty_check" CHECK (char_length("category_translations"."name") >= 1)
);--> statement-breakpoint
ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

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
CREATE INDEX "shops_name_trgm_idx" ON "shops" USING gin (immutable_unaccent("name") gin_trgm_ops);--> statement-breakpoint

-- Users, images and auth
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"username" varchar(100),
	"first_name" varchar(50),
	"last_name" varchar(50),
	"password_hash" text,
	"auth_provider" "auth_provider" NOT NULL,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"user_status" "user_status" NOT NULL,
	"avatar_image_id" uuid,
	"cgv_accepted_at" timestamp with time zone,
	"is_marketing_opted_in" boolean DEFAULT false NOT NULL,
	"is_gift_reserved_email_opted_in" boolean DEFAULT false NOT NULL,
	"locale" "locale",
	"default_currency_code" char(3) DEFAULT 'EUR' NOT NULL,
	"email_verify_token_hash" text,
	"email_verify_token_expires_at" timestamp with time zone,
	"email_verified_at" timestamp with time zone,
	"password_reset_token_hash" text,
	"password_reset_token_expires_at" timestamp with time zone,
	"last_active_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"banned_at" timestamp with time zone,
	"ban_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_verify_token_hash_unique" UNIQUE("email_verify_token_hash")
);--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_default_currency_code_currencies_code_fk" FOREIGN KEY ("default_currency_code") REFERENCES "public"."currencies"("code") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_avatar_image_id_idx" ON "users" USING btree ("avatar_image_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_password_reset_token_hash_idx" ON "users" USING btree ("password_reset_token_hash");--> statement-breakpoint
CREATE INDEX "users_user_status_idx" ON "users" USING btree ("user_status");--> statement-breakpoint

CREATE TABLE "images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"file_key" text NOT NULL,
	"mime" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "size_bytes_non_negative_check" CHECK ("images"."size_bytes" >= 0),
	CONSTRAINT "width_non_negative_check" CHECK ("images"."width" >= 0),
	CONSTRAINT "height_non_negative_check" CHECK ("images"."height" >= 0)
);--> statement-breakpoint
ALTER TABLE "images" ADD CONSTRAINT "images_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "images_uploaded_by_idx" ON "images" USING btree ("uploaded_by");--> statement-breakpoint
CREATE INDEX "images_hash_idx" ON "images" USING btree ("hash");--> statement-breakpoint

-- users and images reference each other, so this foreign key waits for both tables.
ALTER TABLE "users" ADD CONSTRAINT "users_avatar_image_id_images_id_fk" FOREIGN KEY ("avatar_image_id") REFERENCES "public"."images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "access_tokens" (
	"token_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);--> statement-breakpoint
ALTER TABLE "access_tokens" ADD CONSTRAINT "access_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "access_tokens_expires_at_idx" ON "access_tokens" USING btree ("expires_at");--> statement-breakpoint

CREATE TABLE "refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refresh_tokens_token_hash_unique" UNIQUE("token_hash")
);--> statement-breakpoint
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens" USING btree ("expires_at");--> statement-breakpoint

CREATE TABLE "user_deletion_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"email" varchar(254) NOT NULL,
	"deleted_at" timestamp with time zone,
	"hard_deleted_at" timestamp with time zone,
	"reason" "deletion_reason" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_non_empty_check" CHECK (char_length("user_deletion_audit"."email") >= 1)
);--> statement-breakpoint
CREATE UNIQUE INDEX "user_deletion_audit_user_id_unique" ON "user_deletion_audit" USING btree ("user_id");--> statement-breakpoint

-- Items
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(50) NOT NULL,
	"slug" varchar(50) NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_slug_unique" UNIQUE("slug"),
	CONSTRAINT "name_non_empty_check" CHECK (char_length("tags"."name") >= 1),
	CONSTRAINT "slug_slug_check" CHECK ("tags"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tags_created_by_user_id_idx" ON "tags" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "tags_name_trgm_idx" ON "tags" USING gin (immutable_unaccent("name") gin_trgm_ops);--> statement-breakpoint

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
CREATE INDEX "items_description_trgm_idx" ON "items" USING gin (immutable_unaccent("description") gin_trgm_ops);--> statement-breakpoint

CREATE TABLE "item_categories" (
	"item_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_categories_item_id_category_id_pk" PRIMARY KEY("item_id","category_id")
);--> statement-breakpoint
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_categories_category_id_idx" ON "item_categories" USING btree ("category_id");--> statement-breakpoint

CREATE TABLE "item_tags" (
	"item_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_tags_item_id_tag_id_pk" PRIMARY KEY("item_id","tag_id")
);--> statement-breakpoint
ALTER TABLE "item_tags" ADD CONSTRAINT "item_tags_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_tags" ADD CONSTRAINT "item_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_tags_tag_id_idx" ON "item_tags" USING btree ("tag_id");--> statement-breakpoint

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
CREATE UNIQUE INDEX "item_sources_source_url_hash_unique_idx" ON "item_sources" USING btree (md5("source_url")) WHERE "item_sources"."source_url" is not null;--> statement-breakpoint

CREATE TABLE "item_contributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"user_id" uuid,
	"action" "item_contribution_action" NOT NULL,
	"changes" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_contributions_changes_not_empty_check" CHECK ("item_contributions"."changes" <> '{}'::jsonb)
);--> statement-breakpoint
ALTER TABLE "item_contributions" ADD CONSTRAINT "item_contributions_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_contributions" ADD CONSTRAINT "item_contributions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_contributions_item_id_created_at_idx" ON "item_contributions" USING btree ("item_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "item_contributions_user_id_idx" ON "item_contributions" USING btree ("user_id");--> statement-breakpoint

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
);--> statement-breakpoint
ALTER TABLE "item_trending_scores" ADD CONSTRAINT "item_trending_scores_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_trending_scores_score_idx" ON "item_trending_scores" USING btree ("score" DESC NULLS LAST);--> statement-breakpoint

CREATE TABLE "affiliate_clicks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_source_id" uuid,
	"shop_id" uuid,
	"is_affiliated" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "affiliate_clicks" ADD CONSTRAINT "affiliate_clicks_item_source_id_item_sources_id_fk" FOREIGN KEY ("item_source_id") REFERENCES "public"."item_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_clicks" ADD CONSTRAINT "affiliate_clicks_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "affiliate_clicks_item_source_id_idx" ON "affiliate_clicks" USING btree ("item_source_id");--> statement-breakpoint
CREATE INDEX "affiliate_clicks_shop_id_idx" ON "affiliate_clicks" USING btree ("shop_id");--> statement-breakpoint

-- Lists and reservations
CREATE TABLE "lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occasion_type_id" uuid,
	"title" varchar(200) NOT NULL,
	"slug" varchar(80) NOT NULL,
	"description" text,
	"visibility" "list_visibility" DEFAULT 'private' NOT NULL,
	"event_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lists_slug_unique" UNIQUE("slug"),
	CONSTRAINT "title_non_empty_check" CHECK (char_length("lists"."title") >= 1),
	CONSTRAINT "slug_slug_check" CHECK ("lists"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "event_date_range_check" CHECK ("lists"."event_date" BETWEEN '2000-01-01' AND '2100-12-31')
);--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_occasion_type_id_occasion_types_id_fk" FOREIGN KEY ("occasion_type_id") REFERENCES "public"."occasion_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lists_occasion_type_id_idx" ON "lists" USING btree ("occasion_type_id");--> statement-breakpoint

CREATE TABLE "list_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "list_user_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "list_users" ADD CONSTRAINT "list_users_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_users" ADD CONSTRAINT "list_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_list_user" ON "list_users" USING btree ("list_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_active_editor" ON "list_users" USING btree ("list_id") WHERE "list_users"."role" = 'editor';--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_owner" ON "list_users" USING btree ("list_id") WHERE "list_users"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "idx_list_users_user_role" ON "list_users" USING btree ("user_id","role");--> statement-breakpoint
CREATE INDEX "idx_list_users_list_role" ON "list_users" USING btree ("list_id","role");--> statement-breakpoint

CREATE TABLE "list_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"invited_by_user_id" uuid,
	"invited_email" varchar(254) NOT NULL,
	"role" "list_user_role" DEFAULT 'editor' NOT NULL,
	"invite_token_hash" varchar(64) NOT NULL,
	"invite_token_expires_at" timestamp with time zone NOT NULL,
	"invite_status" "invite_status" DEFAULT 'pending' NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_invites_invite_token_hash_unique" UNIQUE("invite_token_hash"),
	CONSTRAINT "list_invites_invite_status_not_expired_check" CHECK ("list_invites"."invite_status" <> 'expired')
);--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_accepted_by_user_id_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_list_invites_list_status" ON "list_invites" USING btree ("list_id","invite_status");--> statement-breakpoint
CREATE INDEX "idx_list_invites_invited_email" ON "list_invites" USING btree ("invited_email");--> statement-breakpoint
CREATE INDEX "list_invites_invited_by_user_id_idx" ON "list_invites" USING btree ("invited_by_user_id");--> statement-breakpoint
CREATE INDEX "list_invites_accepted_by_user_id_idx" ON "list_invites" USING btree ("accepted_by_user_id");--> statement-breakpoint

CREATE TABLE "list_tags" (
	"list_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_tags_list_id_tag_id_pk" PRIMARY KEY("list_id","tag_id")
);--> statement-breakpoint
ALTER TABLE "list_tags" ADD CONSTRAINT "list_tags_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_tags" ADD CONSTRAINT "list_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "list_tags_tag_id_idx" ON "list_tags" USING btree ("tag_id");--> statement-breakpoint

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
CREATE INDEX "list_items_added_by_user_id_idx" ON "list_items" USING btree ("added_by_user_id");--> statement-breakpoint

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
CREATE INDEX "reservations_user_id_idx" ON "reservations" USING btree ("user_id");--> statement-breakpoint

CREATE TABLE "reservation_digests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_sent_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "reservation_digests" ADD CONSTRAINT "reservation_digests_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_digests" ADD CONSTRAINT "reservation_digests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reservation_digests_list_id_user_id_unique" ON "reservation_digests" USING btree ("list_id","user_id");--> statement-breakpoint
CREATE INDEX "reservation_digests_user_id_idx" ON "reservation_digests" USING btree ("user_id");--> statement-breakpoint

-- Moderation, feedback, waitlist and stats
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"target_type" "report_target_type" NOT NULL,
	"target_id" uuid NOT NULL,
	"target_snapshot" jsonb NOT NULL,
	"target_image_id" uuid,
	"reason" "report_reason" NOT NULL,
	"description" text,
	"report_status" "report_status" DEFAULT 'pending' NOT NULL,
	"admin_note" text,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_description_length_check" CHECK (char_length("reports"."description") <= 1000),
	CONSTRAINT "reports_admin_note_length_check" CHECK (char_length("reports"."admin_note") <= 2000)
);--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_target_image_id_images_id_fk" FOREIGN KEY ("target_image_id") REFERENCES "public"."images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reports_report_status_created_at_idx" ON "reports" USING btree ("report_status","created_at");--> statement-breakpoint
CREATE INDEX "reports_target_type_target_id_idx" ON "reports" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "reports_user_id_idx" ON "reports" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reports_target_image_id_idx" ON "reports" USING btree ("target_image_id");--> statement-breakpoint
CREATE INDEX "reports_reviewed_by_user_id_idx" ON "reports" USING btree ("reviewed_by_user_id");--> statement-breakpoint

CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"title" varchar(200) NOT NULL,
	"description" text NOT NULL,
	"context" jsonb,
	"status" "feedback_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_non_empty_check" CHECK (char_length("feedback"."title") >= 1)
);--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_user_id_idx" ON "feedback" USING btree ("user_id");--> statement-breakpoint

CREATE TABLE "waitlist_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"locale" "locale" NOT NULL,
	"consent_given_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirmation_token_hash" varchar(64),
	"confirmation_token_expires_at" timestamp with time zone,
	"confirmation_sent_at" timestamp with time zone,
	"unsubscribe_token_hash" varchar(64),
	"launch_email_sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "waitlist_entries_email_locale_unique" UNIQUE("email","locale"),
	CONSTRAINT "waitlist_entries_confirmation_token_hash_unique" UNIQUE("confirmation_token_hash"),
	CONSTRAINT "waitlist_entries_unsubscribe_token_hash_unique" UNIQUE("unsubscribe_token_hash")
);--> statement-breakpoint
CREATE INDEX "waitlist_entries_unconfirmed_expires_at_idx" ON "waitlist_entries" USING btree ("confirmation_token_expires_at") WHERE "waitlist_entries"."confirmed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "waitlist_entries_launch_email_sent_at_idx" ON "waitlist_entries" USING btree ("launch_email_sent_at") WHERE "waitlist_entries"."launch_email_sent_at" IS NOT NULL;--> statement-breakpoint

CREATE TABLE "daily_stats" (
	"date" date PRIMARY KEY NOT NULL,
	"new_users" integer NOT NULL,
	"items_created" integer NOT NULL,
	"reservations_created" integer NOT NULL,
	"lists_created" integer NOT NULL,
	"list_items_added" integer NOT NULL,
	"computed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "new_users_non_negative_check" CHECK ("daily_stats"."new_users" >= 0),
	CONSTRAINT "items_created_non_negative_check" CHECK ("daily_stats"."items_created" >= 0),
	CONSTRAINT "reservations_created_non_negative_check" CHECK ("daily_stats"."reservations_created" >= 0),
	CONSTRAINT "lists_created_non_negative_check" CHECK ("daily_stats"."lists_created" >= 0),
	CONSTRAINT "list_items_added_non_negative_check" CHECK ("daily_stats"."list_items_added" >= 0)
);
