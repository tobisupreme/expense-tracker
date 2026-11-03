-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('sent', 'failed');

-- CreateTable
CREATE TABLE "reminder_log" (
    "user_id" UUID NOT NULL,
    "digest_date" DATE NOT NULL,
    "status" "ReminderStatus" NOT NULL,
    "sent_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_log_pkey" PRIMARY KEY ("user_id","digest_date")
);

-- AddForeignKey
ALTER TABLE "reminder_log" ADD CONSTRAINT "reminder_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
