-- Written by hand: "locale" is declared in src/shared/db/translations.ts, which drizzle-kit does not read.
CREATE TYPE "public"."locale" AS ENUM('fr', 'en');--> statement-breakpoint
CREATE TABLE "occasion_type_translations" (
	"occasion_type_id" uuid NOT NULL,
	"locale" "locale" NOT NULL,
	"label" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "occasion_type_translations_occasion_type_id_locale_pk" PRIMARY KEY("occasion_type_id","locale"),
	CONSTRAINT "label_non_empty_check" CHECK (char_length("occasion_type_translations"."label") >= 1)
);--> statement-breakpoint
ALTER TABLE "occasion_type_translations" ADD CONSTRAINT "occasion_type_translations_occasion_type_id_occasion_types_id_fk" FOREIGN KEY ("occasion_type_id") REFERENCES "public"."occasion_types"("id") ON DELETE cascade ON UPDATE no action;
