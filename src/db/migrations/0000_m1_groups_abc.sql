CREATE SCHEMA IF NOT EXISTS "lokaajar_dev";
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."curriculum_cp_references" (
	"id" uuid PRIMARY KEY NOT NULL,
	"regulation_code" text DEFAULT 'PERMENDIKDASMEN_13_2025' NOT NULL,
	"education_level" text NOT NULL,
	"phase" text NOT NULL,
	"subject_name" text NOT NULL,
	"element_name" text NOT NULL,
	"cp_text" text NOT NULL,
	"graduate_dimensions" jsonb NOT NULL,
	"version" text DEFAULT '2025.1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "curriculum_cp_references_level_chk" CHECK ("lokaajar_dev"."curriculum_cp_references"."education_level" IN ('SD', 'SMP', 'SMA', 'SMK')),
	CONSTRAINT "curriculum_cp_references_phase_chk" CHECK ("lokaajar_dev"."curriculum_cp_references"."phase" IN ('A', 'B', 'C', 'D', 'E', 'F'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."subscription_plans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"price_monthly_idr" integer NOT NULL,
	"price_yearly_idr" integer NOT NULL,
	"max_teachers" integer NOT NULL,
	"monthly_ai_units" integer NOT NULL,
	"max_concurrent_exam" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_plans_code_unique" UNIQUE("code"),
	CONSTRAINT "subscription_plans_code_chk" CHECK ("lokaajar_dev"."subscription_plans"."code" IN ('TRIAL', 'HEMAT', 'STANDAR', 'BESAR')),
	CONSTRAINT "subscription_plans_non_negative_chk" CHECK ("lokaajar_dev"."subscription_plans"."price_monthly_idr" >= 0 AND "lokaajar_dev"."subscription_plans"."price_yearly_idr" >= 0 AND "lokaajar_dev"."subscription_plans"."max_teachers" > 0 AND "lokaajar_dev"."subscription_plans"."monthly_ai_units" >= 0 AND "lokaajar_dev"."subscription_plans"."max_concurrent_exam" > 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."auth_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"password_hash" text,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."auth_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"active_tenant_id" uuid,
	"active_role" text,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_sessions_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "auth_sessions_active_role_chk" CHECK ("lokaajar_dev"."auth_sessions"."active_role" IS NULL OR "lokaajar_dev"."auth_sessions"."active_role" IN ('SCHOOL_ADMIN', 'TEACHER', 'PROCTOR'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."auth_users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"name" text NOT NULL,
	"password_hash" text,
	"avatar_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."auth_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."academic_years" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"label" text NOT NULL,
	"active_semester" smallint DEFAULT 1 NOT NULL,
	"is_current" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "academic_years_semester_chk" CHECK ("lokaajar_dev"."academic_years"."active_semester" IN (1, 2))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."classrooms" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"name" text NOT NULL,
	"grade_level" text NOT NULL,
	"phase" text NOT NULL,
	"homeroom_teacher_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "classrooms_phase_chk" CHECK ("lokaajar_dev"."classrooms"."phase" IN ('A', 'B', 'C', 'D', 'E', 'F'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."students" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"classroom_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"student_number" text,
	"gender" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "students_gender_chk" CHECK ("lokaajar_dev"."students"."gender" IS NULL OR "lokaajar_dev"."students"."gender" IN ('L', 'P'))
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."subjects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"default_kktp" numeric(5, 2) DEFAULT '75.00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."tenant_audit_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"target_entity" text NOT NULL,
	"target_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_audit_logs_action_nonempty_chk" CHECK (length("lokaajar_dev"."tenant_audit_logs"."action") > 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."tenant_memberships" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"roles" text[] NOT NULL,
	"nip_or_id" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_memberships_roles_valid_chk" CHECK (cardinality("lokaajar_dev"."tenant_memberships"."roles") >= 1 AND "lokaajar_dev"."tenant_memberships"."roles" <@ ARRAY['SCHOOL_ADMIN', 'TEACHER', 'PROCTOR']::text[])
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."tenant_subscriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"billing_cycle" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"current_period_start" timestamp with time zone NOT NULL,
	"current_period_end" timestamp with time zone NOT NULL,
	"ai_units_balance" integer NOT NULL,
	"auto_renew" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_subscriptions_billing_cycle_chk" CHECK ("lokaajar_dev"."tenant_subscriptions"."billing_cycle" IN ('TRIAL', 'MONTHLY', 'YEARLY')),
	CONSTRAINT "tenant_subscriptions_status_chk" CHECK ("lokaajar_dev"."tenant_subscriptions"."status" IN ('ACTIVE', 'EXPIRED', 'CANCELLED')),
	CONSTRAINT "tenant_subscriptions_ai_units_chk" CHECK ("lokaajar_dev"."tenant_subscriptions"."ai_units_balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "lokaajar_dev"."tenants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"institution_type" text NOT NULL,
	"levels" text[] NOT NULL,
	"npsn" text,
	"address" text,
	"principal_name" text,
	"principal_nip" text,
	"letterhead_logo_path" text,
	"join_code" text,
	"join_code_enabled" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_join_code_unique" UNIQUE("join_code"),
	CONSTRAINT "tenants_institution_type_chk" CHECK ("lokaajar_dev"."tenants"."institution_type" IN ('SEKOLAH', 'BIMBEL')),
	CONSTRAINT "tenants_status_chk" CHECK ("lokaajar_dev"."tenants"."status" IN ('ACTIVE', 'SUSPENDED', 'DELETION_PENDING')),
	CONSTRAINT "tenants_levels_nonempty_chk" CHECK (cardinality("lokaajar_dev"."tenants"."levels") >= 1)
);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."auth_accounts" ADD CONSTRAINT "auth_accounts_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."academic_years" ADD CONSTRAINT "academic_years_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."classrooms" ADD CONSTRAINT "classrooms_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."classrooms" ADD CONSTRAINT "classrooms_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "lokaajar_dev"."academic_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."classrooms" ADD CONSTRAINT "classrooms_homeroom_teacher_id_auth_users_id_fk" FOREIGN KEY ("homeroom_teacher_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."students" ADD CONSTRAINT "students_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."students" ADD CONSTRAINT "students_classroom_id_classrooms_id_fk" FOREIGN KEY ("classroom_id") REFERENCES "lokaajar_dev"."classrooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."subjects" ADD CONSTRAINT "subjects_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_audit_logs" ADD CONSTRAINT "tenant_audit_logs_actor_user_id_auth_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_memberships" ADD CONSTRAINT "tenant_memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_memberships" ADD CONSTRAINT "tenant_memberships_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_plan_id_subscription_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "lokaajar_dev"."subscription_plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "curriculum_cp_references_natural_uidx" ON "lokaajar_dev"."curriculum_cp_references" USING btree ("regulation_code","education_level","phase","subject_name","element_name","version");--> statement-breakpoint
CREATE INDEX "curriculum_cp_references_lookup_idx" ON "lokaajar_dev"."curriculum_cp_references" USING btree ("education_level","phase","subject_name");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_accounts_provider_account_uidx" ON "lokaajar_dev"."auth_accounts" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "auth_accounts_user_id_idx" ON "lokaajar_dev"."auth_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_id_idx" ON "lokaajar_dev"."auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_expires_at_idx" ON "lokaajar_dev"."auth_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "auth_verifications_identifier_idx" ON "lokaajar_dev"."auth_verifications" USING btree ("identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "academic_years_tenant_label_uidx" ON "lokaajar_dev"."academic_years" USING btree ("tenant_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "academic_years_one_current_uidx" ON "lokaajar_dev"."academic_years" USING btree ("tenant_id") WHERE "lokaajar_dev"."academic_years"."is_current" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "classrooms_tenant_year_name_uidx" ON "lokaajar_dev"."classrooms" USING btree ("tenant_id","academic_year_id","name");--> statement-breakpoint
CREATE INDEX "classrooms_tenant_year_idx" ON "lokaajar_dev"."classrooms" USING btree ("tenant_id","academic_year_id");--> statement-breakpoint
CREATE UNIQUE INDEX "students_tenant_number_uidx" ON "lokaajar_dev"."students" USING btree ("tenant_id","student_number") WHERE "lokaajar_dev"."students"."student_number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "students_tenant_classroom_active_idx" ON "lokaajar_dev"."students" USING btree ("tenant_id","classroom_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "subjects_tenant_name_uidx" ON "lokaajar_dev"."subjects" USING btree ("tenant_id","name");--> statement-breakpoint
CREATE INDEX "subjects_tenant_code_idx" ON "lokaajar_dev"."subjects" USING btree ("tenant_id","code");--> statement-breakpoint
CREATE INDEX "tenant_audit_logs_tenant_created_idx" ON "lokaajar_dev"."tenant_audit_logs" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_memberships_tenant_user_uidx" ON "lokaajar_dev"."tenant_memberships" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "tenant_memberships_tenant_active_idx" ON "lokaajar_dev"."tenant_memberships" USING btree ("tenant_id","is_active");--> statement-breakpoint
CREATE INDEX "tenant_memberships_user_id_idx" ON "lokaajar_dev"."tenant_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_subscriptions_one_active_uidx" ON "lokaajar_dev"."tenant_subscriptions" USING btree ("tenant_id") WHERE "lokaajar_dev"."tenant_subscriptions"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "tenant_subscriptions_tenant_status_idx" ON "lokaajar_dev"."tenant_subscriptions" USING btree ("tenant_id","status");