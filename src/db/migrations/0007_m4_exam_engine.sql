CREATE TABLE "lokaajar_dev"."exam_answers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"session_question_id" uuid NOT NULL,
	"client_seq" bigint NOT NULL,
	"answer_payload" jsonb NOT NULL,
	"is_flagged_unsure" boolean DEFAULT false NOT NULL,
	"is_correct" boolean,
	"score_awarded" numeric(5, 2),
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_answers_client_seq_nonneg_chk" CHECK ("lokaajar_dev"."exam_answers"."client_seq" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."exam_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exam_session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"status" text DEFAULT 'NOT_STARTED' NOT NULL,
	"device_token_hash" text,
	"question_order_seed" integer NOT NULL,
	"server_started_at" timestamp with time zone,
	"server_ends_at" timestamp with time zone,
	"extra_time_seconds" integer DEFAULT 0 NOT NULL,
	"submitted_at" timestamp with time zone,
	"submission_reason" text,
	"strike_count" integer DEFAULT 0 NOT NULL,
	"total_away_seconds" integer DEFAULT 0 NOT NULL,
	"is_away" boolean DEFAULT false NOT NULL,
	"last_heartbeat_at" timestamp with time zone,
	"auto_score" numeric(6, 2),
	"manual_essay_score" numeric(6, 2),
	"final_score_100" numeric(5, 2),
	"essay_review_status" text DEFAULT 'NOT_REQUIRED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_attempts_status_chk" CHECK ("lokaajar_dev"."exam_attempts"."status" IN ('NOT_STARTED', 'IN_PROGRESS', 'LOCKED', 'SUBMITTED', 'ABSENT')),
	CONSTRAINT "exam_attempts_submission_reason_chk" CHECK ("lokaajar_dev"."exam_attempts"."submission_reason" IS NULL OR "lokaajar_dev"."exam_attempts"."submission_reason" IN ('STUDENT', 'TIMEOUT', 'PROCTOR_FORCE')),
	CONSTRAINT "exam_attempts_essay_review_chk" CHECK ("lokaajar_dev"."exam_attempts"."essay_review_status" IN ('NOT_REQUIRED', 'PENDING', 'COMPLETED')),
	CONSTRAINT "exam_attempts_non_negative_chk" CHECK ("lokaajar_dev"."exam_attempts"."extra_time_seconds" >= 0 AND "lokaajar_dev"."exam_attempts"."strike_count" >= 0 AND "lokaajar_dev"."exam_attempts"."total_away_seconds" >= 0 AND "lokaajar_dev"."exam_attempts"."question_order_seed" >= 1)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."exam_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"title" text NOT NULL,
	"start_date" timestamp with time zone NOT NULL,
	"end_date" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_events_title_nonempty_chk" CHECK (length(trim("lokaajar_dev"."exam_events"."title")) > 0),
	CONSTRAINT "exam_events_status_chk" CHECK ("lokaajar_dev"."exam_events"."status" IN ('DRAFT', 'ACTIVE', 'COMPLETED')),
	CONSTRAINT "exam_events_dates_chk" CHECK ("lokaajar_dev"."exam_events"."end_date" >= "lokaajar_dev"."exam_events"."start_date")
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."exam_proctor_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exam_session_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"actor_user_id" uuid,
	"event_type" text NOT NULL,
	"client_event_id" text,
	"duration_seconds" integer,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_proctor_logs_actor_type_chk" CHECK ("lokaajar_dev"."exam_proctor_logs"."actor_type" IN ('STUDENT_CLIENT', 'PROCTOR', 'SYSTEM')),
	CONSTRAINT "exam_proctor_logs_event_type_chk" CHECK ("lokaajar_dev"."exam_proctor_logs"."event_type" IN ('PAGE_EXIT', 'LOCKED', 'UNLOCKED', 'DEVICE_RESET', 'EXTRA_TIME', 'FORCE_SUBMIT', 'MARKED_ABSENT', 'LATE_CUTOFF')),
	CONSTRAINT "exam_proctor_logs_duration_nonneg_chk" CHECK ("lokaajar_dev"."exam_proctor_logs"."duration_seconds" IS NULL OR "lokaajar_dev"."exam_proctor_logs"."duration_seconds" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."exam_session_questions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exam_session_id" uuid NOT NULL,
	"source_question_id" uuid,
	"order_index" integer NOT NULL,
	"question_snapshot_json" jsonb NOT NULL,
	"weight" numeric(5, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_session_questions_order_chk" CHECK ("lokaajar_dev"."exam_session_questions"."order_index" >= 1),
	CONSTRAINT "exam_session_questions_weight_chk" CHECK ("lokaajar_dev"."exam_session_questions"."weight" > 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."exam_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exam_event_id" uuid,
	"classroom_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"question_bank_id" uuid,
	"created_by" uuid NOT NULL,
	"proctor_id" uuid,
	"title" text NOT NULL,
	"room_label" text,
	"session_code" text NOT NULL,
	"pin_hash" text NOT NULL,
	"active_token" text,
	"duration_minutes" integer NOT NULL,
	"grace_window_sec" integer DEFAULT 30 NOT NULL,
	"scheduled_start_at" timestamp with time zone,
	"scheduled_end_at" timestamp with time zone,
	"strict_mode" boolean DEFAULT true NOT NULL,
	"max_strikes" integer DEFAULT 3 NOT NULL,
	"shuffle_questions" boolean DEFAULT true NOT NULL,
	"shuffle_options" boolean DEFAULT true NOT NULL,
	"show_score_to_student" boolean DEFAULT false NOT NULL,
	"kktp_threshold" numeric(5, 2) DEFAULT '75.00' NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"published_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_sessions_title_nonempty_chk" CHECK (length(trim("lokaajar_dev"."exam_sessions"."title")) > 0),
	CONSTRAINT "exam_sessions_code_len_chk" CHECK (length("lokaajar_dev"."exam_sessions"."session_code") BETWEEN 6 AND 12),
	CONSTRAINT "exam_sessions_active_token_chk" CHECK ("lokaajar_dev"."exam_sessions"."active_token" IS NULL OR length("lokaajar_dev"."exam_sessions"."active_token") = 6),
	CONSTRAINT "exam_sessions_duration_chk" CHECK ("lokaajar_dev"."exam_sessions"."duration_minutes" BETWEEN 5 AND 480),
	CONSTRAINT "exam_sessions_grace_window_chk" CHECK ("lokaajar_dev"."exam_sessions"."grace_window_sec" BETWEEN 30 AND 60),
	CONSTRAINT "exam_sessions_max_strikes_chk" CHECK ("lokaajar_dev"."exam_sessions"."max_strikes" BETWEEN 1 AND 10),
	CONSTRAINT "exam_sessions_kktp_chk" CHECK ("lokaajar_dev"."exam_sessions"."kktp_threshold" >= 0 AND "lokaajar_dev"."exam_sessions"."kktp_threshold" <= 100),
	CONSTRAINT "exam_sessions_status_chk" CHECK ("lokaajar_dev"."exam_sessions"."status" IN ('DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED')),
	CONSTRAINT "exam_sessions_schedule_chk" CHECK ("lokaajar_dev"."exam_sessions"."scheduled_start_at" IS NULL OR "lokaajar_dev"."exam_sessions"."scheduled_end_at" IS NULL OR "lokaajar_dev"."exam_sessions"."scheduled_end_at" > "lokaajar_dev"."exam_sessions"."scheduled_start_at")
);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_answers" ADD CONSTRAINT "exam_answers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_answers" ADD CONSTRAINT "exam_answers_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "lokaajar_dev"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_answers" ADD CONSTRAINT "exam_answers_session_question_id_exam_session_questions_id_fk" FOREIGN KEY ("session_question_id") REFERENCES "lokaajar_dev"."exam_session_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_attempts" ADD CONSTRAINT "exam_attempts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_attempts" ADD CONSTRAINT "exam_attempts_exam_session_id_exam_sessions_id_fk" FOREIGN KEY ("exam_session_id") REFERENCES "lokaajar_dev"."exam_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_attempts" ADD CONSTRAINT "exam_attempts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "lokaajar_dev"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_events" ADD CONSTRAINT "exam_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_events" ADD CONSTRAINT "exam_events_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "lokaajar_dev"."academic_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_proctor_logs" ADD CONSTRAINT "exam_proctor_logs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_proctor_logs" ADD CONSTRAINT "exam_proctor_logs_exam_session_id_exam_sessions_id_fk" FOREIGN KEY ("exam_session_id") REFERENCES "lokaajar_dev"."exam_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_proctor_logs" ADD CONSTRAINT "exam_proctor_logs_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "lokaajar_dev"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_proctor_logs" ADD CONSTRAINT "exam_proctor_logs_actor_user_id_auth_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_session_questions" ADD CONSTRAINT "exam_session_questions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_session_questions" ADD CONSTRAINT "exam_session_questions_exam_session_id_exam_sessions_id_fk" FOREIGN KEY ("exam_session_id") REFERENCES "lokaajar_dev"."exam_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_session_questions" ADD CONSTRAINT "exam_session_questions_source_question_id_questions_id_fk" FOREIGN KEY ("source_question_id") REFERENCES "lokaajar_dev"."questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_exam_event_id_exam_events_id_fk" FOREIGN KEY ("exam_event_id") REFERENCES "lokaajar_dev"."exam_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_classroom_id_classrooms_id_fk" FOREIGN KEY ("classroom_id") REFERENCES "lokaajar_dev"."classrooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "lokaajar_dev"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_question_bank_id_question_banks_id_fk" FOREIGN KEY ("question_bank_id") REFERENCES "lokaajar_dev"."question_banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_created_by_auth_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_sessions" ADD CONSTRAINT "exam_sessions_proctor_id_auth_users_id_fk" FOREIGN KEY ("proctor_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_answers_attempt_question_uidx" ON "lokaajar_dev"."exam_answers" USING btree ("attempt_id","session_question_id");--> statement-breakpoint
CREATE INDEX "exam_answers_tenant_attempt_idx" ON "lokaajar_dev"."exam_answers" USING btree ("tenant_id","attempt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_attempts_session_student_uidx" ON "lokaajar_dev"."exam_attempts" USING btree ("exam_session_id","student_id");--> statement-breakpoint
CREATE INDEX "exam_attempts_tenant_session_status_idx" ON "lokaajar_dev"."exam_attempts" USING btree ("tenant_id","exam_session_id","status");--> statement-breakpoint
CREATE INDEX "exam_attempts_session_heartbeat_idx" ON "lokaajar_dev"."exam_attempts" USING btree ("exam_session_id","last_heartbeat_at");--> statement-breakpoint
CREATE INDEX "exam_events_tenant_year_status_idx" ON "lokaajar_dev"."exam_events" USING btree ("tenant_id","academic_year_id","status");--> statement-breakpoint
CREATE INDEX "exam_proctor_logs_tenant_session_created_idx" ON "lokaajar_dev"."exam_proctor_logs" USING btree ("tenant_id","exam_session_id","created_at");--> statement-breakpoint
CREATE INDEX "exam_proctor_logs_attempt_created_idx" ON "lokaajar_dev"."exam_proctor_logs" USING btree ("attempt_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_proctor_logs_attempt_client_event_uidx" ON "lokaajar_dev"."exam_proctor_logs" USING btree ("attempt_id","client_event_id") WHERE "lokaajar_dev"."exam_proctor_logs"."client_event_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_session_questions_session_order_uidx" ON "lokaajar_dev"."exam_session_questions" USING btree ("exam_session_id","order_index");--> statement-breakpoint
CREATE INDEX "exam_session_questions_tenant_session_idx" ON "lokaajar_dev"."exam_session_questions" USING btree ("tenant_id","exam_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_sessions_session_code_uidx" ON "lokaajar_dev"."exam_sessions" USING btree ("session_code");--> statement-breakpoint
CREATE INDEX "exam_sessions_tenant_status_start_idx" ON "lokaajar_dev"."exam_sessions" USING btree ("tenant_id","status","scheduled_start_at");--> statement-breakpoint
CREATE INDEX "exam_sessions_tenant_classroom_idx" ON "lokaajar_dev"."exam_sessions" USING btree ("tenant_id","classroom_id");--> statement-breakpoint
CREATE INDEX "exam_sessions_tenant_proctor_idx" ON "lokaajar_dev"."exam_sessions" USING btree ("tenant_id","proctor_id");--> statement-breakpoint
CREATE INDEX "exam_sessions_tenant_event_idx" ON "lokaajar_dev"."exam_sessions" USING btree ("tenant_id","exam_event_id");