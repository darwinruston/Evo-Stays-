-- The secret in the address KeyNest sends its "key dropped off" notices to, one
-- per company, and whether a clean is waiting for its key to be put back.
ALTER TABLE "Organization" ADD COLUMN "keynestWebhookToken" TEXT;
CREATE UNIQUE INDEX "Organization_keynestWebhookToken_key" ON "Organization"("keynestWebhookToken");

ALTER TABLE "Clean" ADD COLUMN "keynestWaiting" BOOLEAN NOT NULL DEFAULT false;
