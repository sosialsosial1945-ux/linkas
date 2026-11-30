CREATE TABLE "insight_call_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"role" varchar(10) NOT NULL,
	"outlet_id" uuid NOT NULL,
	"period" varchar(10) NOT NULL,
	"business_date" date NOT NULL,
	"attempt" integer NOT NULL,
	"prompt_tokens" integer,
	"output_tokens" integer,
	"duration_ms" integer NOT NULL,
	"outcome" varchar(12) NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid NOT NULL,
	"period" varchar(10) NOT NULL,
	"business_date" date NOT NULL,
	"block" varchar(12) NOT NULL,
	"vote" varchar(4) NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kasir_outlet_insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"facts_json" jsonb NOT NULL,
	"insight_json" jsonb NOT NULL,
	"source" varchar(20) NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_outlet_insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outlet_id" uuid NOT NULL,
	"period" varchar(10) NOT NULL,
	"business_date" date NOT NULL,
	"facts_json" jsonb NOT NULL,
	"insight_json" jsonb NOT NULL,
	"source" varchar(20) NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "insight_call_logs" ADD CONSTRAINT "insight_call_logs_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_feedback" ADD CONSTRAINT "insight_feedback_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_feedback" ADD CONSTRAINT "insight_feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kasir_outlet_insights" ADD CONSTRAINT "kasir_outlet_insights_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_outlet_insights" ADD CONSTRAINT "owner_outlet_insights_outlet_id_outlets_id_fk" FOREIGN KEY ("outlet_id") REFERENCES "public"."outlets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "insight_call_logs_created_idx" ON "insight_call_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "insight_feedback_outlet_idx" ON "insight_feedback" USING btree ("outlet_id","business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "kasir_outlet_insights_scope_uq" ON "kasir_outlet_insights" USING btree ("outlet_id","business_date");--> statement-breakpoint
CREATE UNIQUE INDEX "owner_outlet_insights_scope_uq" ON "owner_outlet_insights" USING btree ("outlet_id","period","business_date");