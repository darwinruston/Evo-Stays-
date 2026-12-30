-- The flat or unit number the booking system holds for a property, as last
-- read, and when it was read.
ALTER TABLE "Property" ADD COLUMN "pmsUnit" TEXT;
ALTER TABLE "Property" ADD COLUMN "pmsAddressCheckedAt" TIMESTAMP(3);
