-- A cleaner who is allowed to can change the paid time at the end of a clean
-- (billedMinutes: everyone's time added together). Empty means the standard
-- people x time on site.
ALTER TABLE "User" ADD COLUMN "canAdjustHours" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CleanLog" ADD COLUMN "billedMinutes" INTEGER;
