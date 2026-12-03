-- Everybody who already has a login is marked as having seen the welcome tour,
-- so it only opens by itself for people who are new. Done with a default that
-- is then removed, which fills the existing rows whoever runs the migration.
ALTER TABLE "User" ADD COLUMN "tourSeenAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "User" ALTER COLUMN "tourSeenAt" DROP DEFAULT;
