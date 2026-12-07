-- CreateEnum
CREATE TYPE "DashboardRange" AS ENUM ('week', 'two_weeks', 'month');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "dashboard_range" "DashboardRange" NOT NULL DEFAULT 'month';
