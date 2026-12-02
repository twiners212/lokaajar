CREATE TABLE "lokaajar_dev"."payment_transactions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"subscription_id" uuid,
	"actor_user_id" uuid,
	"invoice_number" text NOT NULL,
	"tx_type" text NOT NULL,
	"amount_idr" integer NOT NULL,
	"payment_channel" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"idempotency_key" text,
	"paid_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_transactions_invoice_nonempty_chk" CHECK (length(trim("lokaajar_dev"."payment_transactions"."invoice_number")) > 0),
	CONSTRAINT "payment_transactions_tx_type_chk" CHECK ("lokaajar_dev"."payment_transactions"."tx_type" IN ('SUBSCRIPTION', 'AI_TOPUP')),
	CONSTRAINT "payment_transactions_amount_positive_chk" CHECK ("lokaajar_dev"."payment_transactions"."amount_idr" > 0),
	CONSTRAINT "payment_transactions_channel_chk" CHECK ("lokaajar_dev"."payment_transactions"."payment_channel" IN ('VA_SANDBOX', 'QRIS_SANDBOX', 'DEMO_SIMULATION')),
	CONSTRAINT "payment_transactions_status_chk" CHECK ("lokaajar_dev"."payment_transactions"."status" IN ('PENDING', 'PAID', 'EXPIRED', 'FAILED'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."game_participants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"game_session_id" uuid NOT NULL,
	"student_id" uuid,
	"display_name" text NOT NULL,
	"team_side" text,
	"total_score" integer DEFAULT 0 NOT NULL,
	"correct_count" integer DEFAULT 0 NOT NULL,
	"answered_count" integer DEFAULT 0 NOT NULL,
	"pull_force_total" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"is_connected" boolean DEFAULT true NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_participants_display_name_chk" CHECK (length(trim("lokaajar_dev"."game_participants"."display_name")) > 0),
	CONSTRAINT "game_participants_team_side_chk" CHECK ("lokaajar_dev"."game_participants"."team_side" IS NULL OR "lokaajar_dev"."game_participants"."team_side" IN ('A', 'B', 'COOP')),
	CONSTRAINT "game_participants_counters_nonneg_chk" CHECK ("lokaajar_dev"."game_participants"."total_score" >= 0 AND "lokaajar_dev"."game_participants"."correct_count" >= 0 AND "lokaajar_dev"."game_participants"."answered_count" >= 0 AND "lokaajar_dev"."game_participants"."pull_force_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."game_responses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"game_session_id" uuid NOT NULL,
	"participant_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"selected_key" text NOT NULL,
	"is_correct" boolean NOT NULL,
	"score_awarded" integer DEFAULT 0 NOT NULL,
	"response_time_ms" integer NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_responses_selected_key_chk" CHECK ("lokaajar_dev"."game_responses"."selected_key" IN ('A', 'B', 'C', 'D', 'E')),
	CONSTRAINT "game_responses_nonneg_chk" CHECK ("lokaajar_dev"."game_responses"."score_awarded" >= 0 AND "lokaajar_dev"."game_responses"."response_time_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."game_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"host_user_id" uuid NOT NULL,
	"bank_id" uuid NOT NULL,
	"classroom_id" uuid,
	"title" text NOT NULL,
	"game_mode" text NOT NULL,
	"play_mode" text DEFAULT 'LIVE' NOT NULL,
	"room_code" text NOT NULL,
	"realtime_channel" text NOT NULL,
	"config_json" jsonb NOT NULL,
	"status" text DEFAULT 'LOBBY' NOT NULL,
	"current_question_index" integer DEFAULT -1 NOT NULL,
	"homework_deadline_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_sessions_title_nonempty_chk" CHECK (length(trim("lokaajar_dev"."game_sessions"."title")) > 0),
	CONSTRAINT "game_sessions_mode_chk" CHECK ("lokaajar_dev"."game_sessions"."game_mode" IN ('KUIS_SERENTAK', 'TARIK_TAMBANG_TIM', 'TANTANGAN_KELAS')),
	CONSTRAINT "game_sessions_play_mode_chk" CHECK ("lokaajar_dev"."game_sessions"."play_mode" IN ('LIVE', 'HOMEWORK', 'SPLIT_SCREEN')),
	CONSTRAINT "game_sessions_mode_play_combo_chk" CHECK (("lokaajar_dev"."game_sessions"."game_mode" = 'KUIS_SERENTAK' AND "lokaajar_dev"."game_sessions"."play_mode" IN ('LIVE', 'HOMEWORK')) OR ("lokaajar_dev"."game_sessions"."game_mode" = 'TARIK_TAMBANG_TIM' AND "lokaajar_dev"."game_sessions"."play_mode" IN ('LIVE', 'SPLIT_SCREEN')) OR ("lokaajar_dev"."game_sessions"."game_mode" = 'TANTANGAN_KELAS' AND "lokaajar_dev"."game_sessions"."play_mode" = 'LIVE')),
	CONSTRAINT "game_sessions_room_code_len_chk" CHECK (length("lokaajar_dev"."game_sessions"."room_code") BETWEEN 4 AND 12),
	CONSTRAINT "game_sessions_realtime_channel_chk" CHECK ("lokaajar_dev"."game_sessions"."realtime_channel" = ('lokaajar:game:' || "lokaajar_dev"."game_sessions"."id"::text)),
	CONSTRAINT "game_sessions_status_chk" CHECK ("lokaajar_dev"."game_sessions"."status" IN ('LOBBY', 'RUNNING', 'PAUSED', 'FINISHED')),
	CONSTRAINT "game_sessions_qindex_chk" CHECK ("lokaajar_dev"."game_sessions"."current_question_index" >= -1)
);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" ADD COLUMN "deletion_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" ADD COLUMN "deletion_scheduled_for" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" ADD COLUMN "deletion_requested_by" uuid;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" ADD COLUMN "deletion_reason" text;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."payment_transactions" ADD CONSTRAINT "payment_transactions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."payment_transactions" ADD CONSTRAINT "payment_transactions_subscription_id_tenant_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "lokaajar_dev"."tenant_subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."payment_transactions" ADD CONSTRAINT "payment_transactions_actor_user_id_auth_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_participants" ADD CONSTRAINT "game_participants_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_participants" ADD CONSTRAINT "game_participants_game_session_id_game_sessions_id_fk" FOREIGN KEY ("game_session_id") REFERENCES "lokaajar_dev"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_participants" ADD CONSTRAINT "game_participants_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "lokaajar_dev"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_responses" ADD CONSTRAINT "game_responses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_responses" ADD CONSTRAINT "game_responses_game_session_id_game_sessions_id_fk" FOREIGN KEY ("game_session_id") REFERENCES "lokaajar_dev"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_responses" ADD CONSTRAINT "game_responses_participant_id_game_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "lokaajar_dev"."game_participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_responses" ADD CONSTRAINT "game_responses_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "lokaajar_dev"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_sessions" ADD CONSTRAINT "game_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_sessions" ADD CONSTRAINT "game_sessions_host_user_id_auth_users_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_sessions" ADD CONSTRAINT "game_sessions_bank_id_question_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "lokaajar_dev"."question_banks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."game_sessions" ADD CONSTRAINT "game_sessions_classroom_id_classrooms_id_fk" FOREIGN KEY ("classroom_id") REFERENCES "lokaajar_dev"."classrooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_transactions_invoice_number_uidx" ON "lokaajar_dev"."payment_transactions" USING btree ("invoice_number");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_transactions_tenant_idempotency_uidx" ON "lokaajar_dev"."payment_transactions" USING btree ("tenant_id","idempotency_key") WHERE "lokaajar_dev"."payment_transactions"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "payment_transactions_tenant_created_idx" ON "lokaajar_dev"."payment_transactions" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "payment_transactions_tenant_status_idx" ON "lokaajar_dev"."payment_transactions" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "game_participants_session_student_uidx" ON "lokaajar_dev"."game_participants" USING btree ("game_session_id","student_id") WHERE "lokaajar_dev"."game_participants"."student_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "game_participants_session_display_name_uidx" ON "lokaajar_dev"."game_participants" USING btree ("game_session_id","display_name");--> statement-breakpoint
CREATE INDEX "game_participants_tenant_session_idx" ON "lokaajar_dev"."game_participants" USING btree ("tenant_id","game_session_id");--> statement-breakpoint
CREATE INDEX "game_participants_tenant_session_score_idx" ON "lokaajar_dev"."game_participants" USING btree ("tenant_id","game_session_id","total_score" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "game_participants_session_team_idx" ON "lokaajar_dev"."game_participants" USING btree ("game_session_id","team_side");--> statement-breakpoint
CREATE UNIQUE INDEX "game_responses_participant_question_uidx" ON "lokaajar_dev"."game_responses" USING btree ("participant_id","question_id");--> statement-breakpoint
CREATE INDEX "game_responses_tenant_session_question_idx" ON "lokaajar_dev"."game_responses" USING btree ("tenant_id","game_session_id","question_id");--> statement-breakpoint
CREATE INDEX "game_responses_tenant_session_correct_idx" ON "lokaajar_dev"."game_responses" USING btree ("tenant_id","game_session_id","is_correct");--> statement-breakpoint
CREATE UNIQUE INDEX "game_sessions_room_code_uidx" ON "lokaajar_dev"."game_sessions" USING btree ("room_code");--> statement-breakpoint
CREATE INDEX "game_sessions_tenant_status_created_idx" ON "lokaajar_dev"."game_sessions" USING btree ("tenant_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "game_sessions_tenant_host_idx" ON "lokaajar_dev"."game_sessions" USING btree ("tenant_id","host_user_id");--> statement-breakpoint
CREATE INDEX "game_sessions_tenant_bank_idx" ON "lokaajar_dev"."game_sessions" USING btree ("tenant_id","bank_id");--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" ADD CONSTRAINT "tenants_deletion_requested_by_auth_users_id_fk" FOREIGN KEY ("deletion_requested_by") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenants_deletion_pending_idx" ON "lokaajar_dev"."tenants" USING btree ("status","deletion_scheduled_for") WHERE "lokaajar_dev"."tenants"."status" = 'DELETION_PENDING';--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenants" ADD CONSTRAINT "tenants_deletion_window_chk" CHECK ("lokaajar_dev"."tenants"."deletion_requested_at" IS NULL OR "lokaajar_dev"."tenants"."deletion_scheduled_for" IS NULL OR "lokaajar_dev"."tenants"."deletion_scheduled_for" >= "lokaajar_dev"."tenants"."deletion_requested_at");