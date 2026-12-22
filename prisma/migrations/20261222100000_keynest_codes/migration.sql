-- KeyNest: a company's API key (kept encrypted), the KeyNest key each property
-- uses, and the collection code issued for one clean.
ALTER TABLE "Organization" ADD COLUMN "keynestApiKey" TEXT;

ALTER TABLE "Property" ADD COLUMN "keynestKeyId" TEXT;

ALTER TABLE "Clean"
  ADD COLUMN "keynestCode" TEXT,
  ADD COLUMN "keynestCodeLink" TEXT,
  ADD COLUMN "keynestCodeValidTo" TIMESTAMP(3),
  ADD COLUMN "keynestCodeFor" TEXT,
  ADD COLUMN "keynestCodeDay" TEXT,
  ADD COLUMN "keynestStore" JSONB,
  ADD COLUMN "keynestTriedAt" TIMESTAMP(3),
  ADD COLUMN "keynestError" TEXT,
  ADD COLUMN "keynestProblemNotifiedAt" TIMESTAMP(3);

ALTER TYPE "NotificationKind" ADD VALUE 'KEYNEST_CODE_READY';
ALTER TYPE "NotificationKind" ADD VALUE 'KEYNEST_PROBLEM';
