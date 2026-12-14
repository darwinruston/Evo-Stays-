-- Reminders to the cleaner: to say when they will arrive, and to check in.
ALTER TYPE "NotificationKind" ADD VALUE 'ARRIVAL_REMINDER';
ALTER TYPE "NotificationKind" ADD VALUE 'CHECK_IN_REMINDER';

ALTER TABLE "Clean" ADD COLUMN "arrivalAskedAt" TIMESTAMP(3);
ALTER TABLE "Clean" ADD COLUMN "checkInRemindedAt" TIMESTAMP(3);
