CREATE TABLE "activity_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_name" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"details" text NOT NULL,
	"ip_address" text,
	"timestamp" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"priority" text DEFAULT 'HIGH' NOT NULL,
	"target_roles" jsonb NOT NULL,
	"sender_name" text NOT NULL,
	"sender_role" text NOT NULL,
	"published_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assignment_submissions" (
	"id" text PRIMARY KEY NOT NULL,
	"assignment_id" text NOT NULL,
	"student_id" text NOT NULL,
	"student_name" text NOT NULL,
	"submitted_at" text NOT NULL,
	"attachment_url" text NOT NULL,
	"remarks" text,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"obtained_marks" double precision,
	"teacher_feedback" text,
	"evaluated_at" text
);
--> statement-breakpoint
CREATE TABLE "assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"subject_name" text NOT NULL,
	"batch_id" text NOT NULL,
	"batch_name" text NOT NULL,
	"assigned_by_teacher_name" text NOT NULL,
	"due_date" text NOT NULL,
	"max_marks" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_records" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"student_name" text NOT NULL,
	"roll_number" text NOT NULL,
	"batch_id" text NOT NULL,
	"batch_name" text NOT NULL,
	"date" text NOT NULL,
	"status" text NOT NULL,
	"marked_by_teacher_name" text NOT NULL,
	"remarks" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "batches" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"branch_id" text NOT NULL,
	"branch_name" text NOT NULL,
	"course_id" text NOT NULL,
	"course_name" text NOT NULL,
	"room_number" text NOT NULL,
	"timing" text NOT NULL,
	"max_capacity" integer DEFAULT 60,
	"status" text DEFAULT 'ONGOING' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "batches_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" text PRIMARY KEY NOT NULL,
	"institute_id" text NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"city" text NOT NULL,
	"address" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"branch_admin_name" text,
	"active_revenue" double precision DEFAULT 0,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "branches_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "chapters" (
	"id" text PRIMARY KEY NOT NULL,
	"subject_id" text NOT NULL,
	"name" text NOT NULL,
	"chapter_number" integer NOT NULL,
	"total_lectures" integer DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"target_exam" text NOT NULL,
	"duration_months" integer NOT NULL,
	"total_fee" double precision NOT NULL,
	"description" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "courses_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "exam_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"exam_title" text NOT NULL,
	"student_id" text NOT NULL,
	"student_name" text NOT NULL,
	"started_at" text NOT NULL,
	"submitted_at" text NOT NULL,
	"score" double precision NOT NULL,
	"total_marks" double precision NOT NULL,
	"percentage" double precision NOT NULL,
	"rank" integer DEFAULT 1,
	"accuracy" double precision NOT NULL,
	"correct_answers_count" integer NOT NULL,
	"incorrect_answers_count" integer NOT NULL,
	"unattempted_count" integer NOT NULL,
	"answers_json" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exam_questions" (
	"id" text PRIMARY KEY NOT NULL,
	"exam_id" text NOT NULL,
	"subject_name" text NOT NULL,
	"question_text" text NOT NULL,
	"options_json" jsonb NOT NULL,
	"explanation" text NOT NULL,
	"difficulty" text DEFAULT 'MEDIUM' NOT NULL,
	"marks" double precision NOT NULL,
	"negative_marks" double precision DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "examinations" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"course_name" text NOT NULL,
	"batch_names" jsonb NOT NULL,
	"total_questions" integer NOT NULL,
	"total_marks" double precision NOT NULL,
	"passing_marks" double precision NOT NULL,
	"duration_minutes" integer NOT NULL,
	"starts_at" text NOT NULL,
	"ends_at" text NOT NULL,
	"status" text DEFAULT 'LIVE' NOT NULL,
	"type" text DEFAULT 'MOCK_TEST' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"receipt_number" text NOT NULL,
	"student_id" text NOT NULL,
	"student_name" text NOT NULL,
	"enrollment_number" text NOT NULL,
	"batch_name" text NOT NULL,
	"amount" double precision NOT NULL,
	"payment_method" text NOT NULL,
	"transaction_reference" text NOT NULL,
	"payment_date" text NOT NULL,
	"fee_type" text NOT NULL,
	"status" text DEFAULT 'SUCCESS' NOT NULL,
	CONSTRAINT "fee_payments_receipt_number_unique" UNIQUE("receipt_number")
);
--> statement-breakpoint
CREATE TABLE "file_folders" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"parent_folder_id" text,
	"institute_id" text,
	"branch_id" text,
	"owner_user_id" text NOT NULL,
	"owner_role" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "file_objects" (
	"id" text PRIMARY KEY NOT NULL,
	"folder_id" text,
	"institute_id" text,
	"branch_id" text,
	"owner_user_id" text NOT NULL,
	"uploaded_by_user_id" text NOT NULL,
	"original_file_name" text NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"file_size_bytes" double precision NOT NULL,
	"checksum" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp,
	CONSTRAINT "file_objects_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "file_shares" (
	"id" text PRIMARY KEY NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"permission" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "institutes" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text DEFAULT 'HighStudy Apex Academy' NOT NULL,
	"code" text DEFAULT 'HIGHSTUDY-HQ' NOT NULL,
	"tagline" text,
	"contact_email" text NOT NULL,
	"contact_phone" text NOT NULL,
	"headquarters_address" text NOT NULL,
	"website" text,
	"established_year" integer DEFAULT 2018,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "institutes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "parents" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"occupation" text,
	"address" text
);
--> statement-breakpoint
CREATE TABLE "students" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"enrollment_number" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"branch_id" text NOT NULL,
	"branch_name" text NOT NULL,
	"course_id" text NOT NULL,
	"course_name" text NOT NULL,
	"batch_id" text NOT NULL,
	"batch_name" text NOT NULL,
	"roll_number" text NOT NULL,
	"date_of_birth" text,
	"gender" text DEFAULT 'MALE',
	"parent_name" text,
	"parent_phone" text,
	"admission_date" text NOT NULL,
	"attendance_rate" double precision DEFAULT 100,
	"study_streak_days" integer DEFAULT 1,
	"overall_score_percent" double precision DEFAULT 0,
	"total_fee" double precision NOT NULL,
	"paid_fee" double precision DEFAULT 0 NOT NULL,
	"pending_fee" double precision NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "students_enrollment_number_unique" UNIQUE("enrollment_number")
);
--> statement-breakpoint
CREATE TABLE "study_materials" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"subject_name" text NOT NULL,
	"chapter_name" text,
	"type" text NOT NULL,
	"file_url" text NOT NULL,
	"file_size_bytes" double precision,
	"duration_minutes" integer,
	"uploader_teacher_name" text NOT NULL,
	"uploaded_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subjects" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"course_id" text NOT NULL,
	"color_code" text,
	"icon_name" text
);
--> statement-breakpoint
CREATE TABLE "super_admin_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"login_id" text NOT NULL,
	"password_salt" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text DEFAULT 'Super Admin' NOT NULL,
	"email" text DEFAULT 'admin@highstudy.com' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "super_admin_credentials_login_id_unique" UNIQUE("login_id")
);
--> statement-breakpoint
CREATE TABLE "teachers" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"employee_code" text NOT NULL,
	"designation" text NOT NULL,
	"department" text NOT NULL,
	"specialization" text NOT NULL,
	"qualifications" text NOT NULL,
	"experience_years" integer DEFAULT 5,
	"branch_name" text NOT NULL,
	"rating" double precision DEFAULT 5,
	"joining_date" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT "teachers_employee_code_unique" UNIQUE("employee_code")
);
--> statement-breakpoint
CREATE TABLE "timetable_slots" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"day_of_week" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"subject_name" text NOT NULL,
	"teacher_name" text NOT NULL,
	"room" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"role" text NOT NULL,
	"branch_id" text,
	"branch_name" text,
	"avatar_url" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
