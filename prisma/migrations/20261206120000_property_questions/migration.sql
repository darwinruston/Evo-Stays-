-- CreateTable
CREATE TABLE "PropertyQuestion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CleanAnswer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "logId" TEXT NOT NULL,
    "questionId" TEXT,
    "questionText" TEXT NOT NULL,
    "yes" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CleanAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropertyQuestion_organizationId_idx" ON "PropertyQuestion"("organizationId");

-- CreateIndex
CREATE INDEX "PropertyQuestion_propertyId_idx" ON "PropertyQuestion"("propertyId");

-- CreateIndex
CREATE INDEX "CleanAnswer_organizationId_idx" ON "CleanAnswer"("organizationId");

-- CreateIndex
CREATE INDEX "CleanAnswer_logId_idx" ON "CleanAnswer"("logId");

-- AddForeignKey
ALTER TABLE "PropertyQuestion" ADD CONSTRAINT "PropertyQuestion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyQuestion" ADD CONSTRAINT "PropertyQuestion_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleanAnswer" ADD CONSTRAINT "CleanAnswer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleanAnswer" ADD CONSTRAINT "CleanAnswer_logId_fkey" FOREIGN KEY ("logId") REFERENCES "CleanLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CleanAnswer" ADD CONSTRAINT "CleanAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "PropertyQuestion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same per-company isolation as every other table that carries organizationId,
-- and the grants the restricted runtime role needs on a new table.
ALTER TABLE "PropertyQuestion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PropertyQuestion" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PropertyQuestion"
  USING ("organizationId" = current_setting('app.current_organization_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_organization_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PropertyQuestion" TO evo_app;

ALTER TABLE "CleanAnswer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CleanAnswer" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CleanAnswer"
  USING ("organizationId" = current_setting('app.current_organization_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_organization_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CleanAnswer" TO evo_app;
