-- KEI-248: abort before any change when existing rows would violate the new constraints. None of
-- these can be fixed without deciding what happens to user data, so the deploy stops for a decision.
DO $$
DECLARE
  violations text[] := ARRAY[]::text[];
  violation_count bigint;
BEGIN
  SELECT count(*) INTO violation_count FROM "list_items"
    WHERE "quantity_desired" NOT BETWEEN 1 AND 100;
  IF violation_count > 0 THEN
    violations := violations || format('%s list_items with quantity_desired outside 1..100', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM (
    SELECT "list_id" FROM "list_users" WHERE "role" = 'owner' GROUP BY "list_id" HAVING count(*) > 1
  ) AS lists_with_several_owners;
  IF violation_count > 0 THEN
    violations := violations || format('%s lists with several owners', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "item_sources" WHERE "price" < 0;
  IF violation_count > 0 THEN
    violations := violations || format('%s item_sources with a negative price', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "currencies" WHERE "usd_rate" <= 0;
  IF violation_count > 0 THEN
    violations := violations || format('%s currencies with a usd_rate <= 0', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM (
    SELECT lower("email") FROM "users" GROUP BY lower("email") HAVING count(*) > 1
  ) AS case_duplicate_emails;
  IF violation_count > 0 THEN
    violations := violations || format('%s emails shared by several users ignoring case', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "users" WHERE char_length("email") > 254;
  IF violation_count > 0 THEN
    violations := violations || format('%s users.email longer than 254', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "list_invites" WHERE char_length("invited_email") > 254;
  IF violation_count > 0 THEN
    violations := violations || format('%s list_invites.invited_email longer than 254', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "waitlist_entries" WHERE char_length("email") > 254;
  IF violation_count > 0 THEN
    violations := violations || format('%s waitlist_entries.email longer than 254', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "user_deletion_audit" WHERE char_length("email") > 254;
  IF violation_count > 0 THEN
    violations := violations || format('%s user_deletion_audit.email longer than 254', violation_count);
  END IF;

  SELECT count(*) INTO violation_count FROM "users"
    WHERE "is_cgv_accepted" <> ("cgv_accepted_at" IS NOT NULL);
  IF violation_count > 0 THEN
    violations := violations || format('%s users whose is_cgv_accepted disagrees with cgv_accepted_at', violation_count);
  END IF;

  IF cardinality(violations) > 0 THEN
    RAISE EXCEPTION 'KEI-248 migration aborted, existing rows violate the new constraints: %',
      array_to_string(violations, '; ');
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_email_unique";--> statement-breakpoint
ALTER TABLE "list_items" DROP CONSTRAINT "quantity_desired_non_negative_check";--> statement-breakpoint
DROP INDEX "reservations_list_item_id_idx";--> statement-breakpoint
ALTER TABLE "list_invites" ALTER COLUMN "invited_email" SET DATA TYPE varchar(254);--> statement-breakpoint
ALTER TABLE "user_deletion_audit" ALTER COLUMN "email" SET DATA TYPE varchar(254);--> statement-breakpoint
ALTER TABLE "user_deletion_audit" ALTER COLUMN "hard_deleted_at" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "user_deletion_audit" ALTER COLUMN "hard_deleted_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "email" SET DATA TYPE varchar(254);--> statement-breakpoint
ALTER TABLE "waitlist_entries" ALTER COLUMN "email" SET DATA TYPE varchar(254);--> statement-breakpoint
-- One audit row per deleted account: a user-requested deletion used to get a second row from the
-- hard-delete cron. Keep the user_request row (original email) and take the later hard_deleted_at.
UPDATE "user_deletion_audit" AS "request_row"
SET "hard_deleted_at" = "cron_row"."hard_deleted_at"
FROM "user_deletion_audit" AS "cron_row"
WHERE "cron_row"."user_id" = "request_row"."user_id"
  AND "request_row"."reason" = 'user_request'
  AND "cron_row"."reason" <> 'user_request'
  AND "cron_row"."created_at" > "request_row"."created_at";--> statement-breakpoint
DELETE FROM "user_deletion_audit" AS "cron_row"
USING "user_deletion_audit" AS "request_row"
WHERE "cron_row"."user_id" = "request_row"."user_id"
  AND "request_row"."reason" = 'user_request'
  AND "cron_row"."reason" <> 'user_request'
  AND "cron_row"."created_at" > "request_row"."created_at";--> statement-breakpoint
-- hard_deleted_at defaulted to now() at the deletion request: clear it while the account still exists.
UPDATE "user_deletion_audit" AS "audit"
SET "hard_deleted_at" = NULL
WHERE "audit"."reason" = 'user_request'
  AND EXISTS (SELECT 1 FROM "users" WHERE "users"."id" = "audit"."user_id");--> statement-breakpoint
DO $$
DECLARE
  violation_count bigint;
BEGIN
  SELECT count(*) INTO violation_count FROM (
    SELECT "user_id" FROM "user_deletion_audit" GROUP BY "user_id" HAVING count(*) > 1
  ) AS users_with_several_audit_rows;
  IF violation_count > 0 THEN
    RAISE EXCEPTION 'KEI-248 migration aborted: % users keep several user_deletion_audit rows after the merge',
      violation_count;
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "users" RENAME COLUMN "email_verify_token" TO "email_verify_token_hash";--> statement-breakpoint
ALTER TABLE "users" RENAME CONSTRAINT "users_email_verify_token_unique" TO "users_email_verify_token_hash_unique";--> statement-breakpoint
ALTER TABLE "users" RENAME COLUMN "password_reset_token" TO "password_reset_token_hash";--> statement-breakpoint
ALTER INDEX "users_password_reset_token_idx" RENAME TO "users_password_reset_token_hash_idx";--> statement-breakpoint
ALTER TABLE "list_invites" RENAME COLUMN "invite_token" TO "invite_token_hash";--> statement-breakpoint
ALTER TABLE "list_invites" RENAME CONSTRAINT "list_invites_invite_token_unique" TO "list_invites_invite_token_hash_unique";--> statement-breakpoint
CREATE INDEX "feedback_user_id_idx" ON "feedback" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "item_sources_item_id_idx" ON "item_sources" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "items_image_id_idx" ON "items" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "items_created_by_user_id_idx" ON "items" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "list_invites_invited_by_user_id_idx" ON "list_invites" USING btree ("invited_by_user_id");--> statement-breakpoint
CREATE INDEX "list_invites_accepted_by_user_id_idx" ON "list_invites" USING btree ("accepted_by_user_id");--> statement-breakpoint
CREATE INDEX "list_items_item_id_idx" ON "list_items" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_list_users_owner" ON "list_users" USING btree ("list_id") WHERE "list_users"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "lists_occasion_type_id_idx" ON "lists" USING btree ("occasion_type_id");--> statement-breakpoint
CREATE INDEX "reports_reviewed_by_user_id_idx" ON "reports" USING btree ("reviewed_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_deletion_audit_user_id_unique" ON "user_deletion_audit" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "users_avatar_image_id_idx" ON "users" USING btree ("avatar_image_id");--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "is_cgv_accepted";--> statement-breakpoint
ALTER TABLE "currencies" ADD CONSTRAINT "usd_rate_positive_check" CHECK ("currencies"."usd_rate" > 0);--> statement-breakpoint
ALTER TABLE "item_sources" ADD CONSTRAINT "price_non_negative_check" CHECK ("item_sources"."price" IS NULL OR "item_sources"."price" >= 0);--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "quantity_desired_range_check" CHECK ("list_items"."quantity_desired" BETWEEN 1 AND 100);
