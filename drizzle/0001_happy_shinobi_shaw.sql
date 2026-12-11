ALTER TABLE "courses" ADD COLUMN "additional_fees" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "fee_breakdown" jsonb DEFAULT '[]'::jsonb NOT NULL;