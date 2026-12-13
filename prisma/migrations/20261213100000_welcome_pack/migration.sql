-- CreateTable
CREATE TABLE "PropertyWelcomeItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyWelcomeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CleanWelcomeItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "logId" TEXT NOT NULL,
    "itemId" TEXT,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "putOut" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CleanWelcomeItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropertyWelcomeItem_organizationId_idx" ON "PropertyWelcomeItem"("organizationId");

-- CreateIndex
CREATE INDEX "PropertyWelcomeItem_propertyId_idx" ON "PropertyWelcomeItem"("propertyId");

-- CreateIndex
CREATE INDEX "CleanWelcomeItem_organizationId_idx" ON "CleanWelcomeItem"("organizationId");

-- CreateIndex
CREATE INDEX "CleanWelcomeItem_logId_idx" ON "CleanWelcomeItem"("logId");

-- AddForeignKey
ALTER TABLE "PropertyWelcomeItem" ADD CONSTRAINT "PropertyWelcomeItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyWelcomeItem" ADD CONSTRAINT "PropertyWelcomeItem_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleanWelcomeItem" ADD CONSTRAINT "CleanWelcomeItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleanWelcomeItem" ADD CONSTRAINT "CleanWelcomeItem_logId_fkey" FOREIGN KEY ("logId") REFERENCES "CleanLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleanWelcomeItem" ADD CONSTRAINT "CleanWelcomeItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PropertyWelcomeItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same per-company isolation as every other table that carries organizationId,
-- and the grants the restricted runtime role needs on a new table.
ALTER TABLE "PropertyWelcomeItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PropertyWelcomeItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PropertyWelcomeItem"
  USING ("organizationId" = current_setting('app.current_organization_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_organization_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PropertyWelcomeItem" TO evo_app;

ALTER TABLE "CleanWelcomeItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CleanWelcomeItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CleanWelcomeItem"
  USING ("organizationId" = current_setting('app.current_organization_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_organization_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CleanWelcomeItem" TO evo_app;
