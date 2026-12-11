ALTER TABLE "activity_logs" ADD COLUMN "user_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "announcements" ADD COLUMN "branch_name" text;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "subject_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "attachment_url" text;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD COLUMN "enrollment_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance_records" ADD COLUMN "marked_by_teacher_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "class_level" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "academic_year" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "start_date" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "end_date" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "batches" ADD COLUMN "teacher_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "category" text DEFAULT 'Foundation' NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD COLUMN "subject_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD COLUMN "chapter_id" text;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD COLUMN "chapter_name" text;--> statement-breakpoint
ALTER TABLE "examinations" ADD COLUMN "class_level" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "examinations" ADD COLUMN "course_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "examinations" ADD COLUMN "batch_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD COLUMN "fee_breakdown" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "fee_payments" ADD COLUMN "invoice_pdf_url" text;--> statement-breakpoint
ALTER TABLE "parents" ADD COLUMN "linked_students" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "class_level" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "avatar_url" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "parent_email" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "parent_user_id" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "parent_relation" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "fee_statement_shared_at" text;--> statement-breakpoint
ALTER TABLE "teachers" ADD COLUMN "avatar_url" text;--> statement-breakpoint
ALTER TABLE "teachers" ADD COLUMN "assigned_branch_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "teachers" ADD COLUMN "assigned_subject_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "teachers" ADD COLUMN "assigned_subjects" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "teachers" ADD COLUMN "assigned_batches" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD COLUMN "batch_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD COLUMN "subject_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD COLUMN "teacher_id" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD COLUMN "is_live_class" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "timetable_slots" ADD COLUMN "live_class_url" text;