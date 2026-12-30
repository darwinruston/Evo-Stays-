-- A cleaner account can be switched to a cleaning company with its own staff:
-- it hands the cleans it is given to the people in its team, and their work is
-- invoiced to it.
ALTER TABLE "User" ADD COLUMN "canDelegate" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "companyName" TEXT;
ALTER TABLE "User" ADD COLUMN "teamLeadId" TEXT;
-- Someone a company has taken off its staff, whose past work keeps their name.
ALTER TABLE "User" ADD COLUMN "removedAt" TIMESTAMP(3);

ALTER TABLE "User" ADD CONSTRAINT "User_teamLeadId_fkey"
  FOREIGN KEY ("teamLeadId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "User_teamLeadId_idx" ON "User"("teamLeadId");
