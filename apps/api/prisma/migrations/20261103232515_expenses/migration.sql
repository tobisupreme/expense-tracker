-- CreateEnum
CREATE TYPE "ExpenseKind" AS ENUM ('recurring', 'one_off');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('active', 'paused', 'cancelled');

-- CreateEnum
CREATE TYPE "IntervalUnit" AS ENUM ('day', 'week', 'month', 'year');

-- CreateEnum
CREATE TYPE "ExpenseSource" AS ENUM ('manual', 'import');

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_methods" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "ExpenseKind" NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" UUID,
    "provider" TEXT,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "payment_method_id" UUID,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'active',
    "notes" TEXT,
    "interval_unit" "IntervalUnit",
    "interval_count" INTEGER,
    "anchor_day" INTEGER,
    "next_due_date" DATE,
    "settled_at" TIMESTAMPTZ,
    "source" "ExpenseSource" NOT NULL DEFAULT 'manual',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "paid_on" DATE NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "for_due_date" DATE,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_user_id_name_key" ON "categories"("user_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "payment_methods_user_id_name_key" ON "payment_methods"("user_id", "name");

-- CreateIndex
CREATE INDEX "expenses_user_id_status_next_due_date_idx" ON "expenses"("user_id", "status", "next_due_date");

-- CreateIndex
CREATE INDEX "payments_user_id_paid_on_idx" ON "payments"("user_id", "paid_on");

-- CreateIndex
CREATE INDEX "payments_expense_id_idx" ON "payments"("expense_id");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_methods" ADD CONSTRAINT "payment_methods_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Shape rules Prisma can't express (docs/spec/data-model.md#expenses)
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recurring_has_schedule"
  CHECK ("kind" <> 'recurring' OR ("interval_unit" IS NOT NULL AND "interval_count" >= 1));
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_one_off_no_schedule"
  CHECK ("kind" <> 'one_off' OR ("interval_unit" IS NULL AND "interval_count" IS NULL AND "anchor_day" IS NULL));
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_anchor_day_range" CHECK ("anchor_day" BETWEEN 1 AND 31);
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount_minor" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount_minor" > 0);

-- Seed default categories / payment methods for users created before this migration.
INSERT INTO "categories" ("id", "user_id", "name")
SELECT gen_random_uuid(), u.id, c.name FROM "users" u
CROSS JOIN (VALUES ('Housing'), ('Utilities'), ('Finance'), ('Health'), ('Subscriptions'), ('Other')) AS c(name);
INSERT INTO "payment_methods" ("id", "user_id", "name")
SELECT gen_random_uuid(), u.id, p.name FROM "users" u
CROSS JOIN (VALUES ('Bank Transfer'), ('Debit Card'), ('Credit Card'), ('Cash'), ('Other')) AS p(name);
