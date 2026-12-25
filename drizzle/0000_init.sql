CREATE TABLE "brand_settings" (
	"brand" text PRIMARY KEY NOT NULL,
	"tone" text DEFAULT 'friendly' NOT NULL,
	"allowed_actions" text[] DEFAULT '{reattempt,address_update,prepaid,rto}'::text[] NOT NULL,
	"languages" text[] DEFAULT '{en,hinglish,hi,ta}'::text[] NOT NULL,
	"ops_contact" text DEFAULT '1800-200-3355' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" text NOT NULL,
	"ndr_id" text NOT NULL,
	"awb" text NOT NULL,
	"brand" text NOT NULL,
	"reason_code" text NOT NULL,
	"channel" text DEFAULT 'web' NOT NULL,
	"chat_token" text NOT NULL,
	"telegram_chat_id" text,
	"state" jsonb NOT NULL,
	"stage" text NOT NULL,
	"lang" text NOT NULL,
	"takeover" boolean DEFAULT false NOT NULL,
	"outcome_action" text,
	"handoff_reason" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"first_reply_at" timestamp with time zone,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"next_nudge_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" uuid,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"ok" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"sender" text NOT NULL,
	"body" text NOT NULL,
	"lang" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ndrs" (
	"ndr_id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"awb" text NOT NULL,
	"brand" text NOT NULL,
	"reason_code" text NOT NULL,
	"courier_remark" text DEFAULT '' NOT NULL,
	"attempt_no" integer DEFAULT 1 NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL,
	"cod_amount" integer DEFAULT 0 NOT NULL,
	"customer_name" text NOT NULL,
	"phone" text NOT NULL,
	"preferred_language" text,
	"address" jsonb NOT NULL,
	"item_name" text DEFAULT 'your order' NOT NULL,
	"source" text DEFAULT 'poll' NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opt_outs" (
	"tenant_id" text NOT NULL,
	"phone_hash" text NOT NULL,
	"awb" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opt_outs_tenant_id_awb_pk" PRIMARY KEY("tenant_id","awb")
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"api_key_enc" text NOT NULL,
	"source" text DEFAULT 'ops' NOT NULL,
	"poll_enabled" boolean DEFAULT false NOT NULL,
	"auto_contact" boolean DEFAULT false NOT NULL,
	"last_polled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "timeline_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"awb" text NOT NULL,
	"conversation_id" uuid,
	"type" text NOT NULL,
	"actor" text NOT NULL,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tms_calls" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"status" integer,
	"attempt" integer NOT NULL,
	"ms" integer NOT NULL,
	"replay" boolean DEFAULT false NOT NULL,
	"idempotency_key" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "writebacks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"conversation_id" uuid,
	"awb" text NOT NULL,
	"ndr_id" text NOT NULL,
	"action" text NOT NULL,
	"payload" jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"response" jsonb,
	"next_retry_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "conv_ndr_uq" ON "conversations" USING btree ("ndr_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conv_token_uq" ON "conversations" USING btree ("chat_token");--> statement-breakpoint
CREATE INDEX "conv_stage_idx" ON "conversations" USING btree ("stage","last_message_at");--> statement-breakpoint
CREATE INDEX "conv_nudge_idx" ON "conversations" USING btree ("next_nudge_at");--> statement-breakpoint
CREATE INDEX "msg_conv_idx" ON "messages" USING btree ("conversation_id","id");--> statement-breakpoint
CREATE INDEX "ndrs_tenant_idx" ON "ndrs" USING btree ("tenant_id","attempted_at");--> statement-breakpoint
CREATE INDEX "ndrs_awb_idx" ON "ndrs" USING btree ("awb");--> statement-breakpoint
CREATE INDEX "opt_outs_phone_idx" ON "opt_outs" USING btree ("tenant_id","phone_hash");--> statement-breakpoint
CREATE INDEX "tl_awb_idx" ON "timeline_events" USING btree ("tenant_id","awb","id");--> statement-breakpoint
CREATE INDEX "tms_calls_idx" ON "tms_calls" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "wb_key_uq" ON "writebacks" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "wb_ndr_idx" ON "writebacks" USING btree ("ndr_id","action");--> statement-breakpoint
CREATE INDEX "wb_retry_idx" ON "writebacks" USING btree ("status","next_retry_at");