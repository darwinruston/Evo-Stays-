-- What is at a property. Standard items only get a row once someone counts
-- them or changes how many there should be (see src/lib/inventory.ts).
CREATE TABLE "PropertyInventoryItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "key" TEXT,
    "room" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "expected" INTEGER,
    "quantity" INTEGER,
    "countedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyInventoryItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PropertyInventoryItem_organizationId_idx" ON "PropertyInventoryItem"("organizationId");
CREATE UNIQUE INDEX "PropertyInventoryItem_propertyId_key_key" ON "PropertyInventoryItem"("propertyId", "key");

ALTER TABLE "PropertyInventoryItem" ADD CONSTRAINT "PropertyInventoryItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PropertyInventoryItem" ADD CONSTRAINT "PropertyInventoryItem_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PropertyInventoryItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PropertyInventoryItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PropertyInventoryItem"
  USING ("organizationId" = current_setting('app.current_organization_id', true))
  WITH CHECK ("organizationId" = current_setting('app.current_organization_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PropertyInventoryItem" TO evo_app;
