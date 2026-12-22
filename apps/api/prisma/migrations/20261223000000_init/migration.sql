-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserTokenPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD', 'INVITE');

-- CreateEnum
CREATE TYPE "SchoolStatus" AS ENUM ('ACTIVE', 'PAYMENT_DUE', 'LIMITED', 'PAUSED', 'CLOSED');

-- CreateEnum
CREATE TYPE "BranchStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "ChecklistStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'READY_TO_CHECK', 'DONE');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'INSTRUCTOR', 'OWNER');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'LOCKED', 'DISABLED', 'ANONYMIZED');

-- CreateEnum
CREATE TYPE "StudentStatus" AS ENUM ('PENDING', 'ACTIVE', 'ON_HOLD', 'PASSED', 'LEFT');

-- CreateEnum
CREATE TYPE "Transmission" AS ENUM ('AUTOMATIC', 'MANUAL');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('CAR');

-- CreateEnum
CREATE TYPE "PolicyType" AS ENUM ('TERMS', 'PRIVACY', 'CANCELLATION', 'SCHOOL_RULES');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('PACKAGE', 'SERVICE', 'ADD_ON');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'BOOKED', 'COMPLETED', 'CANCELLED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "CreditReason" AS ENUM ('PURCHASE', 'BOOKING', 'BOOKING_RETURN', 'LOST_TIME', 'ADJUSTMENT', 'TRANSFER', 'REFUND', 'EXPIRY');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CARD', 'CASH', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "InvoiceType" AS ENUM ('INVOICE', 'CREDIT_NOTE');

-- CreateEnum
CREATE TYPE "BookingType" AS ENUM ('LESSON', 'TEST');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('HELD', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'RELEASED');

-- CreateEnum
CREATE TYPE "HoldReason" AS ENUM ('PAYMENT', 'APPROVAL');

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "monthly_cents" INTEGER NOT NULL,
    "max_instructors" INTEGER NOT NULL,
    "max_active_students" INTEGER NOT NULL,
    "max_branches" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schools" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "service_type" TEXT NOT NULL DEFAULT 'DRIVING_SCHOOL',
    "subdomain" TEXT NOT NULL,
    "own_domain" TEXT,
    "status" "SchoolStatus" NOT NULL DEFAULT 'ACTIVE',
    "plan_id" UUID NOT NULL,
    "plan_ends_at" TIMESTAMPTZ(3),
    "stripe_account_id" TEXT,
    "abn" TEXT,
    "gst_registered_from" DATE,
    "invoice_prefix" TEXT NOT NULL DEFAULT 'INV',
    "branding" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_limits" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_features" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "ends_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_features_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_items" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "side" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "ChecklistStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "planned_for" DATE,
    "approved_at" TIMESTAMPTZ(3),
    "approved_by_id" UUID,
    "school_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admins" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "totp_secret_enc" TEXT,
    "is_top_solves" BOOLEAN NOT NULL DEFAULT false,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_schools" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "admin_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_access" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "admin_id" UUID NOT NULL,
    "allowed_by_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "account_id" UUID,
    "device" TEXT,
    "ip" TEXT,
    "success" BOOLEAN NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_invoices" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "month" DATE NOT NULL,
    "lines" JSONB NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "sent_at" TIMESTAMPTZ(3),
    "paid_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL,
    "status" "BranchStatus" NOT NULL DEFAULT 'ACTIVE',
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "opening_hours" JSONB NOT NULL DEFAULT '{}',
    "areas" TEXT[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "learner_rules" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "effective_from" DATE NOT NULL,
    "required_hours" INTEGER NOT NULL,
    "night_hours" INTEGER NOT NULL,
    "under_age" INTEGER NOT NULL,
    "log_book_wording" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "learner_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_documents" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "branch_id" UUID,
    "type" "PolicyType" NOT NULL,
    "version" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_acceptances" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_profiles" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "photo_key" TEXT,
    "short_text" TEXT NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email_verified_at" TIMESTAMPTZ(3),
    "totp_secret_enc" TEXT,
    "totp_confirmed_at" TIMESTAMPTZ(3),
    "totp_last_step" INTEGER,
    "anonymized_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "audience" TEXT NOT NULL,
    "device" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_tokens" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "UserTokenPurpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backup_codes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "backup_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "reset_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "instructor_id" UUID,
    "status" "StudentStatus" NOT NULL DEFAULT 'PENDING',
    "transmission" "Transmission" NOT NULL,
    "licence_checked_at" TIMESTAMPTZ(3),
    "licence_checked_by_id" UUID,
    "licence_expires_on" DATE,
    "emergency_name" TEXT,
    "emergency_phone" TEXT,
    "guardian_name" TEXT,
    "guardian_phone" TEXT,
    "office_notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addresses" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "suburb" TEXT NOT NULL,
    "postcode" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instructors" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "licence_number" TEXT NOT NULL,
    "licence_expires_on" DATE NOT NULL,
    "languages" TEXT[],
    "bio" TEXT,
    "max_active_students" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instructors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_areas" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "instructor_id" UUID NOT NULL,
    "suburb" TEXT NOT NULL,
    "postcode" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instructor_hours" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "instructor_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instructor_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instructor_days" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "instructor_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "instructor_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resources" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "type" "ResourceType" NOT NULL DEFAULT 'CAR',
    "instructor_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "registration" TEXT NOT NULL,
    "transmission" "Transmission" NOT NULL,
    "registration_expires_on" DATE,
    "insurance_expires_on" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_off" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "instructor_id" UUID,
    "resource_id" UUID,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "time_off_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "type" "ProductType" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "minutes" INTEGER,
    "session_minutes" INTEGER,
    "expiry_days" INTEGER,
    "included" TEXT[],
    "needs_instructor" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "available_from" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "type" "ProductType" NOT NULL,
    "name" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "minutes" INTEGER,
    "expires_at" TIMESTAMPTZ(3),
    "order_status" "OrderStatus" NOT NULL DEFAULT 'NEW',
    "order_details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_entries" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "purchase_id" UUID,
    "booking_id" UUID,
    "minutes" INTEGER NOT NULL,
    "reason" "CreditReason" NOT NULL,
    "note" TEXT,
    "created_by_id" UUID,
    "once_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "purchase_id" UUID,
    "late_fee_id" UUID,
    "invoice_id" UUID,
    "amount_cents" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "stripe_payment_intent_id" TEXT,
    "recorded_by_id" UUID,
    "paid_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "stripe_refund_id" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "late_fees" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "waived_at" TIMESTAMPTZ(3),
    "waived_reason" TEXT,
    "waived_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "late_fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "type" "InvoiceType" NOT NULL,
    "number" INTEGER NOT NULL,
    "credit_for_id" UUID,
    "seller" JSONB NOT NULL,
    "buyer" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "gst_cents" INTEGER NOT NULL DEFAULT 0,
    "due_on" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_counters" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "type" "BookingType" NOT NULL DEFAULT 'LESSON',
    "student_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "instructor_id" UUID NOT NULL,
    "resource_id" UUID NOT NULL,
    "purchase_id" UUID,
    "pickup_id" UUID,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "blocked_from" TIMESTAMPTZ(3) NOT NULL,
    "blocked_to" TIMESTAMPTZ(3) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "hold_reason" "HoldReason",
    "held_until" TIMESTAMPTZ(3),
    "policy" JSONB NOT NULL,
    "moved_from_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancelled_by" TEXT,
    "cancel_reason" TEXT,
    "counts_as_late" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "group" TEXT,
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_reports" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),
    "feedback" TEXT,
    "sketch_key" TEXT,
    "next_skill_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill_ratings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skill_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_cards" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "goal" TEXT NOT NULL,
    "steps" TEXT[],
    "picture_key" TEXT,
    "common_mistake" TEXT NOT NULL,
    "safety_check" TEXT NOT NULL,
    "state_notes" JSONB NOT NULL DEFAULT '{}',
    "published_at" TIMESTAMPTZ(3),
    "checked_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_card_reads" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "card_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lesson_card_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "questions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "states" TEXT[],
    "text" TEXT NOT NULL,
    "image_key" TEXT,
    "answers" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "checked_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_quizzes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "skipped_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_quizzes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_quiz_answers" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "quiz_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "asked" JSONB NOT NULL,
    "answer" TEXT,
    "correct" BOOLEAN,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_quiz_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_tokens" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ(3),
    "read_at" TIMESTAMPTZ(3),
    "once_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "actor_type" TEXT NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "record_type" TEXT NOT NULL,
    "record_id" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "schools_subdomain_key" ON "schools"("subdomain");

-- CreateIndex
CREATE UNIQUE INDEX "schools_own_domain_key" ON "schools"("own_domain");

-- CreateIndex
CREATE UNIQUE INDEX "schools_stripe_account_id_key" ON "schools"("stripe_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "school_limits_school_id_id_key" ON "school_limits"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "school_limits_school_id_name_key" ON "school_limits"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "school_features_school_id_id_key" ON "school_features"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "school_features_school_id_name_key" ON "school_features"("school_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "checklist_items_school_id_id_key" ON "checklist_items"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_email_key" ON "platform_admins"("email");

-- CreateIndex
CREATE UNIQUE INDEX "admin_schools_school_id_id_key" ON "admin_schools"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_schools_admin_id_school_id_key" ON "admin_schools"("admin_id", "school_id");

-- CreateIndex
CREATE UNIQUE INDEX "support_access_school_id_id_key" ON "support_access"("school_id", "id");

-- CreateIndex
CREATE INDEX "security_events_school_id_created_at_idx" ON "security_events"("school_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "security_events_school_id_id_key" ON "security_events"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_invoices_number_key" ON "platform_invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "platform_invoices_school_id_id_key" ON "platform_invoices"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_invoices_school_id_month_key" ON "platform_invoices"("school_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_provider_event_id_key" ON "webhook_events"("provider", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_school_id_id_key" ON "branches"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "learner_rules_school_id_id_key" ON "learner_rules"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "learner_rules_school_id_branch_id_effective_from_key" ON "learner_rules"("school_id", "branch_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "settings_school_id_id_key" ON "settings"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "settings_school_id_scope_name_key" ON "settings"("school_id", "scope", "name");

-- CreateIndex
CREATE INDEX "policy_documents_school_id_type_version_idx" ON "policy_documents"("school_id", "type", "version");

-- CreateIndex
CREATE UNIQUE INDEX "policy_documents_school_id_id_key" ON "policy_documents"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_acceptances_school_id_id_key" ON "policy_acceptances"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_acceptances_school_id_policy_id_user_id_key" ON "policy_acceptances"("school_id", "policy_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "team_profiles_school_id_id_key" ON "team_profiles"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "users_school_id_id_key" ON "users"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "users_school_id_email_key" ON "users"("school_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_school_id_user_id_idx" ON "refresh_tokens"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_school_id_id_key" ON "refresh_tokens"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "user_tokens_token_hash_key" ON "user_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "user_tokens_school_id_user_id_idx" ON "user_tokens"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_tokens_school_id_id_key" ON "user_tokens"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "backup_codes_school_id_id_key" ON "backup_codes"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "backup_codes_school_id_user_id_code_hash_key" ON "backup_codes"("school_id", "user_id", "code_hash");

-- CreateIndex
CREATE INDEX "rate_limits_reset_at_idx" ON "rate_limits"("reset_at");

-- CreateIndex
CREATE INDEX "students_school_id_branch_id_status_idx" ON "students"("school_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "students_school_id_instructor_id_idx" ON "students"("school_id", "instructor_id");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_id_key" ON "students"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_user_id_key" ON "students"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "addresses_school_id_id_key" ON "addresses"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "instructors_school_id_id_key" ON "instructors"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "instructors_school_id_user_id_key" ON "instructors"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_areas_school_id_id_key" ON "service_areas"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_areas_school_id_instructor_id_suburb_postcode_key" ON "service_areas"("school_id", "instructor_id", "suburb", "postcode");

-- CreateIndex
CREATE INDEX "instructor_hours_school_id_instructor_id_idx" ON "instructor_hours"("school_id", "instructor_id");

-- CreateIndex
CREATE UNIQUE INDEX "instructor_hours_school_id_id_key" ON "instructor_hours"("school_id", "id");

-- CreateIndex
CREATE INDEX "instructor_days_school_id_instructor_id_date_idx" ON "instructor_days"("school_id", "instructor_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "instructor_days_school_id_id_key" ON "instructor_days"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "resources_school_id_id_key" ON "resources"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "time_off_school_id_id_key" ON "time_off"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "products_school_id_id_key" ON "products"("school_id", "id");

-- CreateIndex
CREATE INDEX "purchases_school_id_student_id_idx" ON "purchases"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_school_id_id_key" ON "purchases"("school_id", "id");

-- CreateIndex
CREATE INDEX "credit_entries_school_id_student_id_idx" ON "credit_entries"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_entries_school_id_id_key" ON "credit_entries"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_entries_school_id_once_key_key" ON "credit_entries"("school_id", "once_key");

-- CreateIndex
CREATE UNIQUE INDEX "payments_stripe_payment_intent_id_key" ON "payments"("stripe_payment_intent_id");

-- CreateIndex
CREATE INDEX "payments_school_id_student_id_idx" ON "payments"("school_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_school_id_id_key" ON "payments"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_stripe_refund_id_key" ON "refunds"("stripe_refund_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_school_id_id_key" ON "refunds"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "late_fees_school_id_id_key" ON "late_fees"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "late_fees_school_id_booking_id_key" ON "late_fees"("school_id", "booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_school_id_id_key" ON "invoices"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_school_id_number_key" ON "invoices"("school_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_counters_school_id_id_key" ON "invoice_counters"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_counters_school_id_key" ON "invoice_counters"("school_id");

-- CreateIndex
CREATE INDEX "bookings_school_id_instructor_id_starts_at_idx" ON "bookings"("school_id", "instructor_id", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_school_id_student_id_starts_at_idx" ON "bookings"("school_id", "student_id", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_status_held_until_idx" ON "bookings"("status", "held_until");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_school_id_id_key" ON "bookings"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_school_id_moved_from_id_key" ON "bookings"("school_id", "moved_from_id");

-- CreateIndex
CREATE UNIQUE INDEX "skills_school_id_id_key" ON "skills"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_reports_school_id_id_key" ON "lesson_reports"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_reports_school_id_booking_id_key" ON "lesson_reports"("school_id", "booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "skill_ratings_school_id_id_key" ON "skill_ratings"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "skill_ratings_school_id_report_id_skill_id_key" ON "skill_ratings"("school_id", "report_id", "skill_id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_cards_school_id_id_key" ON "lesson_cards"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_card_reads_school_id_id_key" ON "lesson_card_reads"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "lesson_card_reads_school_id_card_id_student_id_key" ON "lesson_card_reads"("school_id", "card_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "questions_school_id_id_key" ON "questions"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "session_quizzes_school_id_id_key" ON "session_quizzes"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "session_quizzes_school_id_report_id_key" ON "session_quizzes"("school_id", "report_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_quiz_answers_school_id_id_key" ON "session_quiz_answers"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "session_quiz_answers_school_id_quiz_id_question_id_key" ON "session_quiz_answers"("school_id", "quiz_id", "question_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_token_key" ON "push_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_school_id_id_key" ON "push_tokens"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_school_id_id_key" ON "notifications"("school_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_school_id_once_key_user_id_key" ON "notifications"("school_id", "once_key", "user_id");

-- CreateIndex
CREATE INDEX "audit_log_school_id_created_at_idx" ON "audit_log"("school_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "audit_log_school_id_id_key" ON "audit_log"("school_id", "id");

-- AddForeignKey
ALTER TABLE "schools" ADD CONSTRAINT "schools_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_limits" ADD CONSTRAINT "school_limits_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_features" ADD CONSTRAINT "school_features_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checklist_items" ADD CONSTRAINT "checklist_items_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_schools" ADD CONSTRAINT "admin_schools_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_schools" ADD CONSTRAINT "admin_schools_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "platform_admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access" ADD CONSTRAINT "support_access_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access" ADD CONSTRAINT "support_access_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "platform_admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_access" ADD CONSTRAINT "support_access_school_id_allowed_by_id_fkey" FOREIGN KEY ("school_id", "allowed_by_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_invoices" ADD CONSTRAINT "platform_invoices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learner_rules" ADD CONSTRAINT "learner_rules_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learner_rules" ADD CONSTRAINT "learner_rules_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settings" ADD CONSTRAINT "settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_documents" ADD CONSTRAINT "policy_documents_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_documents" ADD CONSTRAINT "policy_documents_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_acceptances" ADD CONSTRAINT "policy_acceptances_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_acceptances" ADD CONSTRAINT "policy_acceptances_school_id_policy_id_fkey" FOREIGN KEY ("school_id", "policy_id") REFERENCES "policy_documents"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_acceptances" ADD CONSTRAINT "policy_acceptances_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_profiles" ADD CONSTRAINT "team_profiles_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_codes" ADD CONSTRAINT "backup_codes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_codes" ADD CONSTRAINT "backup_codes_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructors" ADD CONSTRAINT "instructors_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructors" ADD CONSTRAINT "instructors_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructors" ADD CONSTRAINT "instructors_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_areas" ADD CONSTRAINT "service_areas_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_areas" ADD CONSTRAINT "service_areas_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_hours" ADD CONSTRAINT "instructor_hours_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_hours" ADD CONSTRAINT "instructor_hours_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_days" ADD CONSTRAINT "instructor_days_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instructor_days" ADD CONSTRAINT "instructor_days_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_school_id_resource_id_fkey" FOREIGN KEY ("school_id", "resource_id") REFERENCES "resources"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_school_id_product_id_fkey" FOREIGN KEY ("school_id", "product_id") REFERENCES "products"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_school_id_purchase_id_fkey" FOREIGN KEY ("school_id", "purchase_id") REFERENCES "purchases"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_school_id_booking_id_fkey" FOREIGN KEY ("school_id", "booking_id") REFERENCES "bookings"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_purchase_id_fkey" FOREIGN KEY ("school_id", "purchase_id") REFERENCES "purchases"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_late_fee_id_fkey" FOREIGN KEY ("school_id", "late_fee_id") REFERENCES "late_fees"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_school_id_invoice_id_fkey" FOREIGN KEY ("school_id", "invoice_id") REFERENCES "invoices"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_school_id_payment_id_fkey" FOREIGN KEY ("school_id", "payment_id") REFERENCES "payments"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_fees" ADD CONSTRAINT "late_fees_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "late_fees" ADD CONSTRAINT "late_fees_school_id_booking_id_fkey" FOREIGN KEY ("school_id", "booking_id") REFERENCES "bookings"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_school_id_credit_for_id_fkey" FOREIGN KEY ("school_id", "credit_for_id") REFERENCES "invoices"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_counters" ADD CONSTRAINT "invoice_counters_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_branch_id_fkey" FOREIGN KEY ("school_id", "branch_id") REFERENCES "branches"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_instructor_id_fkey" FOREIGN KEY ("school_id", "instructor_id") REFERENCES "instructors"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_resource_id_fkey" FOREIGN KEY ("school_id", "resource_id") REFERENCES "resources"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_purchase_id_fkey" FOREIGN KEY ("school_id", "purchase_id") REFERENCES "purchases"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_pickup_id_fkey" FOREIGN KEY ("school_id", "pickup_id") REFERENCES "addresses"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_school_id_moved_from_id_fkey" FOREIGN KEY ("school_id", "moved_from_id") REFERENCES "bookings"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_reports" ADD CONSTRAINT "lesson_reports_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_reports" ADD CONSTRAINT "lesson_reports_school_id_booking_id_fkey" FOREIGN KEY ("school_id", "booking_id") REFERENCES "bookings"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_reports" ADD CONSTRAINT "lesson_reports_school_id_next_skill_id_fkey" FOREIGN KEY ("school_id", "next_skill_id") REFERENCES "skills"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_ratings" ADD CONSTRAINT "skill_ratings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_ratings" ADD CONSTRAINT "skill_ratings_school_id_report_id_fkey" FOREIGN KEY ("school_id", "report_id") REFERENCES "lesson_reports"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_ratings" ADD CONSTRAINT "skill_ratings_school_id_skill_id_fkey" FOREIGN KEY ("school_id", "skill_id") REFERENCES "skills"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_cards" ADD CONSTRAINT "lesson_cards_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_cards" ADD CONSTRAINT "lesson_cards_school_id_skill_id_fkey" FOREIGN KEY ("school_id", "skill_id") REFERENCES "skills"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_card_reads" ADD CONSTRAINT "lesson_card_reads_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_card_reads" ADD CONSTRAINT "lesson_card_reads_school_id_card_id_fkey" FOREIGN KEY ("school_id", "card_id") REFERENCES "lesson_cards"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_card_reads" ADD CONSTRAINT "lesson_card_reads_school_id_student_id_fkey" FOREIGN KEY ("school_id", "student_id") REFERENCES "students"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_school_id_skill_id_fkey" FOREIGN KEY ("school_id", "skill_id") REFERENCES "skills"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_quizzes" ADD CONSTRAINT "session_quizzes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_quizzes" ADD CONSTRAINT "session_quizzes_school_id_report_id_fkey" FOREIGN KEY ("school_id", "report_id") REFERENCES "lesson_reports"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_quiz_answers" ADD CONSTRAINT "session_quiz_answers_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_quiz_answers" ADD CONSTRAINT "session_quiz_answers_school_id_quiz_id_fkey" FOREIGN KEY ("school_id", "quiz_id") REFERENCES "session_quizzes"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_quiz_answers" ADD CONSTRAINT "session_quiz_answers_school_id_question_id_fkey" FOREIGN KEY ("school_id", "question_id") REFERENCES "questions"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_school_id_user_id_fkey" FOREIGN KEY ("school_id", "user_id") REFERENCES "users"("school_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules Prisma cannot describe. Append this file to the FIRST migration
-- (`prisma migrate dev --create-only`, paste, then apply). Tested by apps/api/test/db-rules.test.ts.
--
-- A NEW school table in a later migration needs its own copy of section 2 for that table.
-- The test "every school table is protected" fails if you forget.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. ROLES -----------------------------------------------------------------------------------------
-- Created once per server as a superuser, with passwords (docs/OPERATIONS.md). NOLOGIN here is only
-- a safe default for tests and new machines.
--   lms_app       school requests. Row-level security always applies.
--   lms_platform  Top Solves and school admin portals. Has NO access to student, booking or money tables.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lms_app') THEN CREATE ROLE lms_app NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lms_platform') THEN CREATE ROLE lms_platform NOLOGIN; END IF;
END $$;

GRANT USAGE ON SCHEMA public TO lms_app, lms_platform;

-- 2. EACH SCHOOL SEES ONLY ITSELF ------------------------------------------------------------------
-- The API runs every request in a transaction that starts with:
--   SELECT set_config('app.school_id', '<school id from the login token>', true);
-- With no school set, current_school() is NULL and every table looks empty.
CREATE FUNCTION current_school() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.school_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name = 'school_id' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY one_school ON %I TO lms_app
                    USING (school_id = current_school()) WITH CHECK (school_id = current_school())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO lms_app', t);
  END LOOP;
END $$;

ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools FORCE ROW LEVEL SECURITY;
CREATE POLICY one_school ON schools TO lms_app USING (id = current_school());
GRANT SELECT ON schools, plans TO lms_app;

-- Only Top Solves sets these; a school may read its own.
REVOKE INSERT, UPDATE, DELETE ON school_limits, school_features, platform_invoices FROM lms_app;
REVOKE ALL ON admin_schools FROM lms_app;

-- Stripe events are recorded in the same transaction that adds the credits.
GRANT SELECT, INSERT ON webhook_events TO lms_app;

-- Attempt counters hold only hashes, so they need no school.
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO lms_app;

-- 3. PLATFORM ROLE ---------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['schools','school_limits','school_features','checklist_items','admin_schools',
                           'support_access','security_events','platform_invoices','audit_log'] LOOP
    EXECUTE format('CREATE POLICY platform ON %I TO lms_platform USING (true) WITH CHECK (true)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO lms_platform', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON plans, platform_admins TO lms_platform;

-- Locking an account needs an account's id, school and status: never its name, email or phone.
CREATE POLICY platform_select ON users FOR SELECT TO lms_platform USING (true);
CREATE POLICY platform_update ON users FOR UPDATE TO lms_platform USING (true) WITH CHECK (true);
GRANT SELECT (id, school_id, role, status), UPDATE (status, updated_at) ON users TO lms_platform;
CREATE POLICY platform_select ON refresh_tokens FOR SELECT TO lms_platform USING (true);
CREATE POLICY platform_update ON refresh_tokens FOR UPDATE TO lms_platform USING (true) WITH CHECK (true);
GRANT SELECT (id, school_id, user_id, revoked_at), UPDATE (revoked_at, updated_at) ON refresh_tokens TO lms_platform;

-- 4. NO DOUBLE BOOKINGS ----------------------------------------------------------------------------
-- The travel gap is inside blocked_from/blocked_to. '[)' lets one block start when another ends.
-- Statuses match OCCUPYING in packages/shared/src/state.ts.
ALTER TABLE bookings
  ADD CONSTRAINT booking_instructor_free EXCLUDE USING gist
    (instructor_id WITH =, tstzrange(blocked_from, blocked_to, '[)') WITH &&)
    WHERE (status IN ('HELD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')),
  ADD CONSTRAINT booking_resource_free EXCLUDE USING gist
    (resource_id WITH =, tstzrange(blocked_from, blocked_to, '[)') WITH &&)
    WHERE (status IN ('HELD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')),
  ADD CONSTRAINT booking_student_free EXCLUDE USING gist
    (student_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (status IN ('HELD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')),
  ADD CONSTRAINT booking_times CHECK
    (blocked_from <= starts_at AND starts_at < ends_at AND ends_at <= blocked_to AND minutes >= 0),
  ADD CONSTRAINT booking_hold CHECK
    ((status = 'HELD') = (held_until IS NOT NULL AND hold_reason IS NOT NULL));

-- 5. LISTS THAT ONLY GROW --------------------------------------------------------------------------
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['credit_entries','refunds','invoices','audit_log','security_events',
                           'policy_acceptances'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION refuse_change()', t);
    EXECUTE format('REVOKE UPDATE, DELETE ON %I FROM lms_app, lms_platform', t);
  END LOOP;
END $$;

-- 6. VALUES THAT MUST MAKE SENSE -------------------------------------------------------------------
ALTER TABLE credit_entries
  ADD CONSTRAINT credit_not_zero CHECK (minutes <> 0),
  ADD CONSTRAINT credit_note CHECK (reason <> 'ADJUSTMENT' OR length(trim(coalesce(note, ''))) > 0);
ALTER TABLE skill_ratings ADD CONSTRAINT rating_1_to_4 CHECK (rating BETWEEN 1 AND 4);
ALTER TABLE products ADD CONSTRAINT product_values CHECK
  (price_cents >= 0 AND ((type = 'PACKAGE' AND minutes > 0) OR (type <> 'PACKAGE' AND minutes IS NULL)));
ALTER TABLE payments ADD CONSTRAINT payment_positive CHECK (amount_cents > 0);
ALTER TABLE refunds ADD CONSTRAINT refund_positive CHECK (amount_cents > 0);
ALTER TABLE time_off
  ADD CONSTRAINT time_off_one_target CHECK (num_nonnulls(instructor_id, resource_id) = 1),
  ADD CONSTRAINT time_off_order CHECK (starts_at < ends_at);
ALTER TABLE instructor_hours ADD CONSTRAINT hours_valid CHECK
  (weekday BETWEEN 1 AND 7 AND start_time ~ '^([01]\d|2[0-3]):[0-5]\d$'
   AND end_time ~ '^([01]\d|2[0-3]):[0-5]\d$' AND start_time < end_time);
