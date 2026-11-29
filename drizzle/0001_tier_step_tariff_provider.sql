ALTER TABLE "profit_rules" DROP CONSTRAINT "profit_rules_calc_mode_check";--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "short_name" varchar(40);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "provider_group" varchar(20) DEFAULT 'NONE' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "provider_label" varchar(60);--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "default_channel" varchar(20) DEFAULT 'EDC_FISIK' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "interbank_extra_cost" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "accent" varchar(20);--> statement-breakpoint
ALTER TABLE "profit_rules" ADD COLUMN "tier_step" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "profit_rules" ADD COLUMN "tier_fee" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "profit_rules" ADD COLUMN "interbank_profit_add" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "provider" varchar(40);--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_provider_group_check" CHECK (provider_group IN ('BANK', 'EWALLET', 'BILLER', 'OPERATOR', 'NONE'));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_default_channel_check" CHECK (default_channel IN ('EDC_FISIK', 'BRILINK_MOBILE', 'LAINNYA'));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_interbank_extra_cost_check" CHECK (interbank_extra_cost >= 0);--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_tier_step_check" CHECK (tier_step >= 0);--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_tier_fee_check" CHECK (tier_fee >= 0);--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_interbank_profit_add_check" CHECK (interbank_profit_add >= 0);--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_tier_step_requires_step_check" CHECK (calc_mode <> 'TIER_STEP' OR tier_step >= 1);--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_calc_mode_check" CHECK (calc_mode IN ('FLAT_TIER', 'PERCENTAGE', 'SELL_MINUS_COST', 'TIER_STEP'));