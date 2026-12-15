-- When the cleaner pressed "I've got it" on the list of supplies to leave out.
ALTER TABLE "CleanLog" ADD COLUMN "suppliesCheckedAt" TIMESTAMP(3);
