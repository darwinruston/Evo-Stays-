-- A check-in time the office has set for the next guests of one clean, for
-- example when they have asked to arrive early.
ALTER TABLE "Clean" ADD COLUMN "guestArrivalAt" TIMESTAMP(3);

ALTER TYPE "NotificationKind" ADD VALUE 'GUEST_ARRIVAL_CHANGED';
