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
  ('JPY', 'Japanese Yen',        '¥',   0, 149.50000000);
