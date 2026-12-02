CREATE TABLE "lokaajar_dev"."exam_item_analyses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exam_session_id" uuid NOT NULL,
	"sample_size_n" integer NOT NULL,
	"small_sample_warning" boolean NOT NULL,
	"mean_score" numeric(5, 2),
	"highest_score" numeric(5, 2),
	"lowest_score" numeric(5, 2),
	"pass_rate_pct" numeric(5, 2),
	"reliability_coeff" numeric(5, 4),
	"reliability_method" text NOT NULL,
	"items_metrics_json" jsonb NOT NULL,
	"topic_mastery_json" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_item_analyses_sample_size_chk" CHECK ("lokaajar_dev"."exam_item_analyses"."sample_size_n" >= 0),
	CONSTRAINT "exam_item_analyses_reliability_method_chk" CHECK ("lokaajar_dev"."exam_item_analyses"."reliability_method" IN ('KR20', 'CRONBACH_ALPHA')),
	CONSTRAINT "exam_item_analyses_pass_rate_chk" CHECK ("lokaajar_dev"."exam_item_analyses"."pass_rate_pct" IS NULL OR ("lokaajar_dev"."exam_item_analyses"."pass_rate_pct" >= 0 AND "lokaajar_dev"."exam_item_analyses"."pass_rate_pct" <= 100))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."attendance_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"attendance_session_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_records_status_chk" CHECK ("lokaajar_dev"."attendance_records"."status" IN ('HADIR', 'SAKIT', 'IZIN', 'ALPA'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."attendance_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"classroom_id" uuid NOT NULL,
	"subject_id" uuid,
	"teacher_id" uuid NOT NULL,
	"session_date" date NOT NULL,
	"topic_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."gradebook_columns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"classroom_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"semester" smallint NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"weight" numeric(5, 2) DEFAULT '1.00' NOT NULL,
	"source_exam_session_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gradebook_columns_semester_chk" CHECK ("lokaajar_dev"."gradebook_columns"."semester" IN (1, 2)),
	CONSTRAINT "gradebook_columns_category_chk" CHECK ("lokaajar_dev"."gradebook_columns"."category" IN ('HARIAN', 'TUGAS', 'SUMATIF', 'PAS')),
	CONSTRAINT "gradebook_columns_title_nonempty_chk" CHECK (length(trim("lokaajar_dev"."gradebook_columns"."title")) > 0),
	CONSTRAINT "gradebook_columns_weight_positive_chk" CHECK ("lokaajar_dev"."gradebook_columns"."weight" > 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."gradebook_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"column_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"score" numeric(5, 2),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gradebook_entries_score_range_chk" CHECK ("lokaajar_dev"."gradebook_entries"."score" IS NULL OR ("lokaajar_dev"."gradebook_entries"."score" >= 0 AND "lokaajar_dev"."gradebook_entries"."score" <= 100))
);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_item_analyses" ADD CONSTRAINT "exam_item_analyses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."exam_item_analyses" ADD CONSTRAINT "exam_item_analyses_exam_session_id_exam_sessions_id_fk" FOREIGN KEY ("exam_session_id") REFERENCES "lokaajar_dev"."exam_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_records" ADD CONSTRAINT "attendance_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_records" ADD CONSTRAINT "attendance_records_attendance_session_id_attendance_sessions_id_fk" FOREIGN KEY ("attendance_session_id") REFERENCES "lokaajar_dev"."attendance_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_records" ADD CONSTRAINT "attendance_records_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "lokaajar_dev"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_sessions" ADD CONSTRAINT "attendance_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_sessions" ADD CONSTRAINT "attendance_sessions_classroom_id_classrooms_id_fk" FOREIGN KEY ("classroom_id") REFERENCES "lokaajar_dev"."classrooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_sessions" ADD CONSTRAINT "attendance_sessions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "lokaajar_dev"."subjects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."attendance_sessions" ADD CONSTRAINT "attendance_sessions_teacher_id_auth_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_columns" ADD CONSTRAINT "gradebook_columns_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_columns" ADD CONSTRAINT "gradebook_columns_classroom_id_classrooms_id_fk" FOREIGN KEY ("classroom_id") REFERENCES "lokaajar_dev"."classrooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_columns" ADD CONSTRAINT "gradebook_columns_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "lokaajar_dev"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_columns" ADD CONSTRAINT "gradebook_columns_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "lokaajar_dev"."academic_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_columns" ADD CONSTRAINT "gradebook_columns_source_exam_session_id_exam_sessions_id_fk" FOREIGN KEY ("source_exam_session_id") REFERENCES "lokaajar_dev"."exam_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_entries" ADD CONSTRAINT "gradebook_entries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_entries" ADD CONSTRAINT "gradebook_entries_column_id_gradebook_columns_id_fk" FOREIGN KEY ("column_id") REFERENCES "lokaajar_dev"."gradebook_columns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."gradebook_entries" ADD CONSTRAINT "gradebook_entries_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "lokaajar_dev"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_item_analyses_session_uidx" ON "lokaajar_dev"."exam_item_analyses" USING btree ("exam_session_id");--> statement-breakpoint
CREATE INDEX "exam_item_analyses_tenant_session_idx" ON "lokaajar_dev"."exam_item_analyses" USING btree ("tenant_id","exam_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_records_session_student_uidx" ON "lokaajar_dev"."attendance_records" USING btree ("attendance_session_id","student_id");--> statement-breakpoint
CREATE INDEX "attendance_records_tenant_session_idx" ON "lokaajar_dev"."attendance_records" USING btree ("tenant_id","attendance_session_id");--> statement-breakpoint
CREATE INDEX "attendance_records_tenant_student_idx" ON "lokaajar_dev"."attendance_records" USING btree ("tenant_id","student_id");--> statement-breakpoint
CREATE INDEX "attendance_sessions_tenant_classroom_date_idx" ON "lokaajar_dev"."attendance_sessions" USING btree ("tenant_id","classroom_id","session_date");--> statement-breakpoint
CREATE INDEX "attendance_sessions_tenant_subject_date_idx" ON "lokaajar_dev"."attendance_sessions" USING btree ("tenant_id","subject_id","session_date");--> statement-breakpoint
CREATE INDEX "attendance_sessions_tenant_teacher_date_idx" ON "lokaajar_dev"."attendance_sessions" USING btree ("tenant_id","teacher_id","session_date");--> statement-breakpoint
CREATE INDEX "gradebook_columns_tenant_scope_idx" ON "lokaajar_dev"."gradebook_columns" USING btree ("tenant_id","classroom_id","subject_id","academic_year_id","semester");--> statement-breakpoint
CREATE INDEX "gradebook_columns_tenant_exam_session_idx" ON "lokaajar_dev"."gradebook_columns" USING btree ("tenant_id","source_exam_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gradebook_entries_column_student_uidx" ON "lokaajar_dev"."gradebook_entries" USING btree ("column_id","student_id");--> statement-breakpoint
CREATE INDEX "gradebook_entries_tenant_column_idx" ON "lokaajar_dev"."gradebook_entries" USING btree ("tenant_id","column_id");--> statement-breakpoint
CREATE INDEX "gradebook_entries_tenant_student_idx" ON "lokaajar_dev"."gradebook_entries" USING btree ("tenant_id","student_id");