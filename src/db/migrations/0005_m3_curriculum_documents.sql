CREATE TABLE "lokaajar_dev"."curriculum_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"cp_reference_id" uuid,
	"parent_doc_id" uuid,
	"doc_type" text NOT NULL,
	"title" text NOT NULL,
	"grade_phase" text NOT NULL,
	"effective_weeks" integer NOT NULL,
	"jp_per_week" integer NOT NULL,
	"total_jp" integer NOT NULL,
	"pedagogy_model" text NOT NULL,
	"graduate_dimensions" text[] NOT NULL,
	"facility_context" text DEFAULT '' NOT NULL,
	"content_json" jsonb NOT NULL,
	"is_ai_draft" boolean DEFAULT false NOT NULL,
	"reviewed_by_teacher" boolean DEFAULT false NOT NULL,
	"visibility" text DEFAULT 'PRIVATE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "curriculum_documents_doc_type_chk" CHECK ("lokaajar_dev"."curriculum_documents"."doc_type" IN ('PROTA', 'PROMES', 'ATP', 'RPM', 'MODUL_AJAR', 'LKPD')),
	CONSTRAINT "curriculum_documents_title_nonempty_chk" CHECK (length(trim("lokaajar_dev"."curriculum_documents"."title")) > 0),
	CONSTRAINT "curriculum_documents_grade_phase_chk" CHECK ("lokaajar_dev"."curriculum_documents"."grade_phase" IN ('A', 'B', 'C', 'D', 'E', 'F')),
	CONSTRAINT "curriculum_documents_jp_deterministic_chk" CHECK ("lokaajar_dev"."curriculum_documents"."effective_weeks" > 0 AND "lokaajar_dev"."curriculum_documents"."jp_per_week" > 0 AND "lokaajar_dev"."curriculum_documents"."total_jp" = ("lokaajar_dev"."curriculum_documents"."effective_weeks" * "lokaajar_dev"."curriculum_documents"."jp_per_week")),
	CONSTRAINT "curriculum_documents_visibility_chk" CHECK ("lokaajar_dev"."curriculum_documents"."visibility" IN ('PRIVATE', 'SHARED_LIBRARY')),
	CONSTRAINT "curriculum_documents_graduate_dims_valid_chk" CHECK ("lokaajar_dev"."curriculum_documents"."graduate_dimensions" <@ ARRAY['KEIMANAN_KETAKWAAN', 'KEWARGAAN', 'PENALARAN_KRITIS', 'KREATIVITAS', 'KOLABORASI', 'KEMANDIRIAN', 'KESEHATAN', 'KOMUNIKASI']::text[])
);
--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" ADD CONSTRAINT "curriculum_documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "lokaajar_dev"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" ADD CONSTRAINT "curriculum_documents_author_id_auth_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "lokaajar_dev"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" ADD CONSTRAINT "curriculum_documents_academic_year_id_academic_years_id_fk" FOREIGN KEY ("academic_year_id") REFERENCES "lokaajar_dev"."academic_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" ADD CONSTRAINT "curriculum_documents_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "lokaajar_dev"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" ADD CONSTRAINT "curriculum_documents_cp_reference_id_curriculum_cp_references_id_fk" FOREIGN KEY ("cp_reference_id") REFERENCES "lokaajar_dev"."curriculum_cp_references"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lokaajar_dev"."curriculum_documents" ADD CONSTRAINT "curriculum_documents_parent_doc_id_fk" FOREIGN KEY ("parent_doc_id") REFERENCES "lokaajar_dev"."curriculum_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "curriculum_documents_tenant_vis_type_updated_idx" ON "lokaajar_dev"."curriculum_documents" USING btree ("tenant_id","visibility","doc_type","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "curriculum_documents_tenant_author_type_idx" ON "lokaajar_dev"."curriculum_documents" USING btree ("tenant_id","author_id","doc_type");--> statement-breakpoint
CREATE INDEX "curriculum_documents_tenant_parent_idx" ON "lokaajar_dev"."curriculum_documents" USING btree ("tenant_id","parent_doc_id");