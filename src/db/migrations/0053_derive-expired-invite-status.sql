DROP INDEX "uniq_list_invites_pending_per_list";--> statement-breakpoint
UPDATE "list_invites" SET "invite_status" = 'pending' WHERE "invite_status" = 'expired';--> statement-breakpoint
ALTER TABLE "list_invites" ADD CONSTRAINT "list_invites_invite_status_not_expired_check" CHECK ("list_invites"."invite_status" <> 'expired');
