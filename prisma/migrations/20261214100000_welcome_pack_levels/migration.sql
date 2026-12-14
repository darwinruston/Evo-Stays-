-- Welcome pack items are kept track of by level, like stock, instead of a count
-- and a tick.

-- The updates below have to reach every company's rows, so row security is not
-- forced on the table owner while they run. It is forced again at the end.
ALTER TABLE "PropertyWelcomeItem" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "CleanWelcomeItem" NO FORCE ROW LEVEL SECURITY;

-- A count already typed in stays, as part of the item's name.
UPDATE "PropertyWelcomeItem" SET "name" = "quantity" || ' × ' || "name" WHERE "quantity" > 1;
UPDATE "CleanWelcomeItem" SET "name" = "quantity" || ' × ' || "name" WHERE "quantity" > 1;

-- AlterTable
ALTER TABLE "PropertyWelcomeItem"
  ADD COLUMN "band" "StockLevelBand" NOT NULL DEFAULT 'HIGH',
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  DROP COLUMN "quantity";

-- AlterTable
ALTER TABLE "CleanWelcomeItem" ADD COLUMN "band" "StockLevelBand";
UPDATE "CleanWelcomeItem" SET "band" = CASE WHEN "putOut" THEN 'HIGH'::"StockLevelBand" ELSE 'NONE'::"StockLevelBand" END;
ALTER TABLE "CleanWelcomeItem"
  ALTER COLUMN "band" SET NOT NULL,
  DROP COLUMN "putOut",
  DROP COLUMN "quantity";

ALTER TABLE "PropertyWelcomeItem" FORCE ROW LEVEL SECURITY;
ALTER TABLE "CleanWelcomeItem" FORCE ROW LEVEL SECURITY;
