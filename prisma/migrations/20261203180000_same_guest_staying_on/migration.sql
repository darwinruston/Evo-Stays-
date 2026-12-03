-- CreateEnum
CREATE TYPE "StayOn" AS ENUM ('NONE', 'ASK', 'KEPT', 'REMOVED');

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'STAY_ON_CHECK';

-- AlterTable
ALTER TABLE "Clean"
  ADD COLUMN "stayOn" "StayOn" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "stayOnWasSeen" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "stayOnRemindedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SyncedPmsReservation"
  ADD COLUMN "guestName" TEXT,
  ADD COLUMN "confirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "awaitingHorizon" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SyncedBookingEvent" ADD COLUMN "guestName" TEXT;
