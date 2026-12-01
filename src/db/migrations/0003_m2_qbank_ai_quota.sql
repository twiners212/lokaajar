CREATE TABLE "lokaajar_dev"."ai_quota_ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid,
	"delta_units" integer NOT NULL,
	"reason" text NOT NULL,
	"reference_id" text,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_quota_ledger_delta_nonzero_chk" CHECK ("lokaajar_dev"."ai_quota_ledger"."delta_units" <> 0),
	CONSTRAINT "ai_quota_ledger_reason_chk" CHECK ("lokaajar_dev"."ai_quota_ledger"."reason" IN ('DOC_GEN', 'QUESTION_GEN', 'GAME_GEN', 'ROLLBACK_FAILURE', 'TOPUP', 'CYCLE_RESET'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."question_banks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"title" text NOT NULL,
	"grade_phase" text NOT NULL,
	"visibility" text DEFAULT 'PRIVATE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_banks_title_nonempty_chk" CHECK (length(trim("lokaajar_dev"."question_banks"."title")) > 0),
	CONSTRAINT "question_banks_grade_phase_chk" CHECK ("lokaajar_dev"."question_banks"."grade_phase" IN ('A', 'B', 'C', 'D', 'E', 'F')),
	CONSTRAINT "question_banks_visibility_chk" CHECK ("lokaajar_dev"."question_banks"."visibility" IN ('PRIVATE', 'SHARED_LIBRARY'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."questions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"bank_id" uuid NOT NULL,
	"question_type" text NOT NULL,
	"topic_tag" text NOT NULL,
	"difficulty_label" text DEFAULT 'MEDIUM' NOT NULL,
	"weight" numeric(5, 2) DEFAULT '1.00' NOT NULL,
	"stem_html" text NOT NULL,
	"media_path" text,
	"options_json" jsonb NOT NULL,
	"answer_key_json" jsonb NOT NULL,
	"rubric_text" text,
	"source" text DEFAULT 'MANUAL' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "questions_type_chk" CHECK ("lokaajar_dev"."questions"."question_type" IN ('MCQ', 'SHORT_ANSWER', 'MATCHING', 'ESSAY')),
	CONSTRAINT "questions_topic_nonempty_chk" CHECK (length(trim("lokaajar_dev"."questions"."topic_tag")) > 0),
	CONSTRAINT "questions_stem_nonempty_chk" CHECK (length(trim("lokaajar_dev"."questions"."stem_html")) > 0),
	CONSTRAINT "questions_difficulty_chk" CHECK ("lokaajar_dev"."questions"."difficulty_label" IN ('EASY', 'MEDIUM', 'HARD')),
	CONSTRAINT "questions_weight_positive_chk" CHECK ("lokaajar_dev"."questions"."weight" > 0),
	CONSTRAINT "questions_source_chk" CHECK ("lokaajar_dev"."questions"."source" IN ('MANUAL', 'IMPORT_EXCEL', 'IMPORT_WORD', 'AI_DRAFT'))
);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."ai_quota_ledger" ADD CONSTRAINT "ai_quota_ledger_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."ai_quota_ledger" ADD CONSTRAINT "ai_quota_ledger_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."question_banks" ADD CONSTRAINT "question_banks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."question_banks" ADD CONSTRAINT "question_banks_author_id_auth_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."question_banks" ADD CONSTRAINT "question_banks_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "lokaajar_dev"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."questions" ADD CONSTRAINT "questions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."questions" ADD CONSTRAINT "questions_bank_id_question_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "lokaajar_dev"."question_banks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_quota_ledger_tenant_created_idx" ON "lokaajar_dev"."ai_quota_ledger" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_quota_ledger_tenant_idempotency_uidx" ON "lokaajar_dev"."ai_quota_ledger" USING btree ("tenant_id","idempotency_key") WHERE "lokaajar_dev"."ai_quota_ledger"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "question_banks_tenant_vis_subject_idx" ON "lokaajar_dev"."question_banks" USING btree ("tenant_id","visibility","subject_id");--> statement-breakpoint
CREATE INDEX "question_banks_tenant_author_idx" ON "lokaajar_dev"."question_banks" USING btree ("tenant_id","author_id");--> statement-breakpoint
CREATE INDEX "questions_tenant_bank_type_idx" ON "lokaajar_dev"."questions" USING btree ("tenant_id","bank_id","question_type");--> statement-breakpoint
CREATE INDEX "questions_tenant_topic_idx" ON "lokaajar_dev"."questions" USING btree ("tenant_id","topic_tag");--> statement-breakpoint
CREATE INDEX "questions_tenant_bank_difficulty_idx" ON "lokaajar_dev"."questions" USING btree ("tenant_id","bank_id","difficulty_label");