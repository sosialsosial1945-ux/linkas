CREATE TABLE "ai_insights_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope_key" varchar(60) NOT NULL,
	"metrics_json" jsonb NOT NULL,
	"narrative_json" jsonb,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_insights_cache_scope_key_unique" UNIQUE("scope_key")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"action" varchar(50) NOT NULL,
	"entity_type" varchar(40) NOT NULL,
	"entity_id" uuid,
	"old_value" jsonb,
	"new_value" jsonb,
	"ip_address" varchar(45),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid,
	"category" varchar(40) NOT NULL,
	"amount" bigint NOT NULL,
	"note" varchar(200) NOT NULL,
	"receipt_key" text,
	"status" varchar(20) DEFAULT 'ACTIVE' NOT NULL,
	"void_reason" varchar(300),
	"voided_by" uuid,
	"voided_at" timestamp with time zone,
	"business_date" date NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expenses_category_check" CHECK (category IN ('KERTAS_STRUK', 'LISTRIK_AIR', 'INTERNET', 'GAJI', 'SEWA', 'KONSUMSI', 'TRANSPORT', 'LAINNYA')),
	CONSTRAINT "expenses_status_check" CHECK (status IN ('ACTIVE', 'VOIDED')),
	CONSTRAINT "expenses_amount_check" CHECK (amount >= 500 AND amount <= 500000000),
	CONSTRAINT "expenses_void_pair_check" CHECK ((status = 'ACTIVE' AND voided_by IS NULL AND voided_at IS NULL) OR (status = 'VOIDED' AND voided_by IS NOT NULL AND voided_at IS NOT NULL AND length(btrim(coalesce(void_reason, ''))) >= 5))
);
--> statement-breakpoint
CREATE TABLE "outlets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(16) NOT NULL,
	"name" varchar(100) NOT NULL,
	"address" text,
	"timezone" varchar(40) DEFAULT 'Asia/Jakarta' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outlets_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(30) NOT NULL,
	"name" varchar(80) NOT NULL,
	"category" varchar(30) NOT NULL,
	"cash_flow_direction" varchar(16) DEFAULT 'INFLOW' NOT NULL,
	"default_cost_amount" bigint DEFAULT 0 NOT NULL,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_code_unique" UNIQUE("code"),
	CONSTRAINT "products_category_check" CHECK (category IN ('PERBANKAN', 'EWALLET', 'EMONEY', 'TAGIHAN_PPOB', 'ANGSURAN', 'PULSA_DATA', 'VOUCHER_ACC', 'LAINNYA')),
	CONSTRAINT "products_cash_flow_direction_check" CHECK (cash_flow_direction IN ('INFLOW', 'OUTFLOW')),
	CONSTRAINT "products_default_cost_amount_check" CHECK (default_cost_amount >= 0)
);
--> statement-breakpoint
CREATE TABLE "profit_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid,
	"product_id" uuid NOT NULL,
	"calc_mode" varchar(20) DEFAULT 'FLAT_TIER' NOT NULL,
	"min_amount" bigint DEFAULT 0 NOT NULL,
	"max_amount" bigint NOT NULL,
	"profit_amount" bigint DEFAULT 0 NOT NULL,
	"rate_bps" integer DEFAULT 0 NOT NULL,
	"min_profit" bigint DEFAULT 0 NOT NULL,
	"max_profit" bigint,
	"rounding_unit" integer DEFAULT 1000 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profit_rules_calc_mode_check" CHECK (calc_mode IN ('FLAT_TIER', 'PERCENTAGE', 'SELL_MINUS_COST')),
	CONSTRAINT "profit_rules_min_amount_check" CHECK (min_amount >= 0),
	CONSTRAINT "profit_rules_max_amount_check" CHECK (max_amount >= min_amount),
	CONSTRAINT "profit_rules_profit_amount_check" CHECK (profit_amount >= 0),
	CONSTRAINT "profit_rules_rate_bps_check" CHECK (rate_bps >= 0 AND rate_bps <= 2500),
	CONSTRAINT "profit_rules_min_profit_check" CHECK (min_profit >= 0),
	CONSTRAINT "profit_rules_max_profit_check" CHECK (max_profit IS NULL OR max_profit >= min_profit),
	CONSTRAINT "profit_rules_rounding_unit_check" CHECK (rounding_unit IN (1, 500, 1000)),
	CONSTRAINT "profit_rules_percentage_requires_rate_check" CHECK (calc_mode <> 'PERCENTAGE' OR rate_bps >= 1)
);
--> statement-breakpoint
CREATE TABLE "receivable_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receivable_id" uuid NOT NULL,
	"amount" bigint NOT NULL,
	"payment_method" varchar(20) NOT NULL,
	"note" varchar(200),
	"business_date" date NOT NULL,
	"received_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receivable_payments_amount_check" CHECK (amount >= 1000),
	CONSTRAINT "receivable_payments_payment_method_check" CHECK (payment_method IN ('CASH', 'TRANSFER', 'QRIS'))
);
--> statement-breakpoint
CREATE TABLE "receivables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid NOT NULL,
	"source_transaction_id" uuid,
	"type" varchar(20) NOT NULL,
	"party_name" varchar(100) NOT NULL,
	"amount" bigint NOT NULL,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'OPEN' NOT NULL,
	"note" varchar(300) NOT NULL,
	"due_date" date,
	"business_date" date NOT NULL,
	"created_by" uuid NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"write_off_expense_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receivables_type_check" CHECK (type IN ('KASBON', 'SALAH_TF', 'DANA_TALANGAN')),
	CONSTRAINT "receivables_status_check" CHECK (status IN ('OPEN', 'PARTIAL', 'SETTLED', 'WRITTEN_OFF')),
	CONSTRAINT "receivables_amount_check" CHECK (amount >= 1000),
	CONSTRAINT "receivables_paid_amount_check" CHECK (paid_amount >= 0 AND paid_amount <= amount),
	CONSTRAINT "receivables_settled_pair_check" CHECK ((status IN ('OPEN', 'PARTIAL') AND resolved_by IS NULL AND resolved_at IS NULL) OR (status IN ('SETTLED', 'WRITTEN_OFF') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tx_number" varchar(30) NOT NULL,
	"idempotency_key" varchar(64) NOT NULL,
	"outlet_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"channel" varchar(20) NOT NULL,
	"payment_method" varchar(20) NOT NULL,
	"principal_amount" bigint NOT NULL,
	"profit_amount" bigint NOT NULL,
	"cost_amount" bigint DEFAULT 0 NOT NULL,
	"total_amount" bigint NOT NULL,
	"net_profit" bigint NOT NULL,
	"is_profit_overridden" boolean DEFAULT false NOT NULL,
	"reference_no" varchar(40),
	"note" varchar(200),
	"status" varchar(20) DEFAULT 'POSTED' NOT NULL,
	"business_date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transactions_tx_number_unique" UNIQUE("tx_number"),
	CONSTRAINT "transactions_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "transactions_channel_check" CHECK (channel IN ('EDC_FISIK', 'BRILINK_MOBILE', 'LAINNYA')),
	CONSTRAINT "transactions_payment_method_check" CHECK (payment_method IN ('CASH', 'TRANSFER', 'QRIS', 'DEBIT_EDC')),
	CONSTRAINT "transactions_status_check" CHECK (status IN ('POSTED', 'PENDING_VOID', 'VOIDED')),
	CONSTRAINT "transactions_principal_amount_check" CHECK (principal_amount >= 1000 AND principal_amount <= 500000000),
	CONSTRAINT "transactions_profit_amount_check" CHECK (profit_amount >= 0 AND profit_amount <= 50000000),
	CONSTRAINT "transactions_cost_amount_check" CHECK (cost_amount >= 0 AND cost_amount <= 50000000),
	CONSTRAINT "transactions_total_amount_check" CHECK (total_amount = principal_amount + profit_amount),
	CONSTRAINT "transactions_net_profit_check" CHECK (net_profit = profit_amount - cost_amount)
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_code" varchar(20) NOT NULL,
	"name" varchar(100) NOT NULL,
	"role" varchar(20) NOT NULL,
	"outlet_id" uuid,
	"password_hash" text NOT NULL,
	"failed_login_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_user_code_unique" UNIQUE("user_code"),
	CONSTRAINT "users_role_check" CHECK (role IN ('OWNER', 'STAFF')),
	CONSTRAINT "users_outlet_scope_check" CHECK ((role = 'STAFF' AND outlet_id IS NOT NULL) OR (role = 'OWNER' AND outlet_id IS NULL)),
	CONSTRAINT "users_failed_login_count_check" CHECK (failed_login_count >= 0),
	CONSTRAINT "users_user_code_upper_check" CHECK (user_code = upper(user_code))
);
--> statement-breakpoint
CREATE TABLE "void_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"reason" varchar(300) NOT NULL,
	"status" varchar(20) DEFAULT 'PENDING' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"owner_note" varchar(300),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "void_requests_status_check" CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
	CONSTRAINT "void_requests_reason_check" CHECK (length(btrim(reason)) >= 5),
	CONSTRAINT "void_requests_review_pair_check" CHECK ((status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL) OR (status <> 'PENDING' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivable_payments" ADD CONSTRAINT "receivable_payments_receivable_id_receivables_id_fk" FOREIGN KEY ("receivable_id") REFERENCES "public"."receivables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivable_payments" ADD CONSTRAINT "receivable_payments_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_source_transaction_id_transactions_id_fk" FOREIGN KEY ("source_transaction_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receivables" ADD CONSTRAINT "receivables_write_off_expense_id_expenses_id_fk" FOREIGN KEY ("write_off_expense_id") REFERENCES "public"."expenses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "void_requests" ADD CONSTRAINT "void_requests_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "void_requests" ADD CONSTRAINT "void_requests_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "void_requests" ADD CONSTRAINT "void_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "void_requests" ADD CONSTRAINT "void_requests_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "audit_logs_action_idx" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_id_idx" ON "audit_logs" USING btree ("entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "expenses_outlet_id_idx" ON "expenses" USING btree ("outlet_id");--> statement-breakpoint
CREATE INDEX "expenses_category_idx" ON "expenses" USING btree ("category");--> statement-breakpoint
CREATE INDEX "expenses_business_date_idx" ON "expenses" USING btree ("business_date");--> statement-breakpoint
CREATE INDEX "expenses_status_idx" ON "expenses" USING btree ("status");--> statement-breakpoint
CREATE INDEX "outlets_is_active_idx" ON "outlets" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "products_category_idx" ON "products" USING btree ("category");--> statement-breakpoint
CREATE INDEX "products_is_favorite_idx" ON "products" USING btree ("is_favorite");--> statement-breakpoint
CREATE INDEX "products_is_active_idx" ON "products" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "profit_rules_outlet_id_idx" ON "profit_rules" USING btree ("outlet_id");--> statement-breakpoint
CREATE INDEX "profit_rules_product_id_idx" ON "profit_rules" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "profit_rules_lookup_idx" ON "profit_rules" USING btree ("product_id","outlet_id","is_active");--> statement-breakpoint
CREATE INDEX "receivable_payments_receivable_id_idx" ON "receivable_payments" USING btree ("receivable_id");--> statement-breakpoint
CREATE INDEX "receivable_payments_business_date_idx" ON "receivable_payments" USING btree ("business_date");--> statement-breakpoint
CREATE INDEX "receivables_outlet_status_idx" ON "receivables" USING btree ("outlet_id","status");--> statement-breakpoint
CREATE INDEX "receivables_source_transaction_id_idx" ON "receivables" USING btree ("source_transaction_id");--> statement-breakpoint
CREATE INDEX "receivables_type_idx" ON "receivables" USING btree ("type");--> statement-breakpoint
CREATE INDEX "receivables_status_idx" ON "receivables" USING btree ("status");--> statement-breakpoint
CREATE INDEX "receivables_business_date_idx" ON "receivables" USING btree ("business_date");--> statement-breakpoint
CREATE INDEX "transactions_outlet_date_status_idx" ON "transactions" USING btree ("outlet_id","business_date","status");--> statement-breakpoint
CREATE INDEX "transactions_date_status_idx" ON "transactions" USING btree ("business_date","status");--> statement-breakpoint
CREATE INDEX "transactions_user_id_idx" ON "transactions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "transactions_product_id_idx" ON "transactions" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "transactions_status_idx" ON "transactions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "transactions_created_at_idx" ON "transactions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "user_sessions_revoked_at_idx" ON "user_sessions" USING btree ("revoked_at");--> statement-breakpoint
CREATE INDEX "users_user_code_idx" ON "users" USING btree ("user_code");--> statement-breakpoint
CREATE INDEX "users_outlet_id_idx" ON "users" USING btree ("outlet_id");--> statement-breakpoint
CREATE INDEX "users_is_active_idx" ON "users" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "void_requests_transaction_id_idx" ON "void_requests" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "void_requests_outlet_id_idx" ON "void_requests" USING btree ("outlet_id");--> statement-breakpoint
CREATE INDEX "void_requests_status_idx" ON "void_requests" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "void_requests_one_pending_per_tx_idx" ON "void_requests" USING btree ("transaction_id") WHERE status = 'PENDING';--> statement-breakpoint
-- Anti-overlap rentang tarif (docs/02 2.3 "Validasi Antar-Field").
-- Tidak bisa diekspresikan lewat Drizzle schema, jadi ditulis manual di sini:
-- dua aturan aktif untuk (outlet_id, product_id) yang sama tidak boleh punya
-- rentang nominal yang bertabrakan. `coalesce` dipakai supaya tarif global
-- (outlet_id NULL) juga saling diperiksa, karena NULL = NULL tidak pernah true.
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "profit_rules" ADD CONSTRAINT "profit_rules_no_overlap_excl" EXCLUDE USING gist (
	coalesce(outlet_id, '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
	product_id WITH =,
	int8range(min_amount, max_amount, '[]') WITH &&
) WHERE (is_active);
