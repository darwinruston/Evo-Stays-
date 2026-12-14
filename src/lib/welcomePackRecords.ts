// Changing what is in a welcome pack. Shared by the office's actions and the
// cleaner's: the callers check who may touch the property first. Every change
// goes in the activity log, so the office can see what a cleaner altered.

import type { ScopedPrismaClient } from "@/lib/prisma";
import type { ActionResult } from "@/lib/actionResult";
import { logAudit } from "@/lib/audit";
import { propertyDisplayName } from "@/lib/address";
import { WELCOME_ITEMS_MAX, WELCOME_NAME_MAX } from "@/lib/welcomePack";
import { bandToDb, isStockLevelBand } from "@/lib/stock";

type Who = { organizationId: string; actorId: string; propertyId: string };

const propertyNames = { select: { id: true, nickname: true, name: true, address: true } } as const;

export async function addWelcomeItemRecord(db: ScopedPrismaClient, who: Who, formData: FormData): Promise<ActionResult> {
  const raw = formData.get("name");
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return { error: "Say what goes in the pack." };
  if (name.length > WELCOME_NAME_MAX) return { error: `Keep the item under ${WELCOME_NAME_MAX} characters.` };
  const property = await db.property.findFirst({ where: { id: who.propertyId }, ...propertyNames });
  if (!property) return { error: "That property no longer exists." };
  const existing = await db.propertyWelcomeItem.findMany({ where: { propertyId: who.propertyId }, select: { name: true } });
  if (existing.length >= WELCOME_ITEMS_MAX) {
    return { error: `A welcome pack can have up to ${WELCOME_ITEMS_MAX} items.` };
  }
  if (existing.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
    return { error: "That is already in the pack." };
  }

  await db.propertyWelcomeItem.create({
    data: { organizationId: who.organizationId, propertyId: who.propertyId, name },
  });
  await logAudit(db, {
    actorId: who.actorId,
    entityType: "Property",
    entityId: who.propertyId,
    summary: `Added "${name}" to the welcome pack at ${propertyDisplayName(property)}`,
  });
}

export async function removeWelcomeItemRecord(db: ScopedPrismaClient, who: Who, itemId: string): Promise<void> {
  // Looked up through the property, so a crafted id can't reach another one's pack.
  const item = await db.propertyWelcomeItem.findFirst({
    where: { id: itemId, propertyId: who.propertyId },
    select: { name: true, property: propertyNames },
  });
  if (!item) return;

  await db.propertyWelcomeItem.deleteMany({ where: { id: itemId, propertyId: who.propertyId } });
  await logAudit(db, {
    actorId: who.actorId,
    entityType: "Property",
    entityId: who.propertyId,
    summary: `Removed "${item.name}" from the welcome pack at ${propertyDisplayName(item.property)}`,
  });
}

// Putting a level right from a property's page, the same as for stock.
export async function setWelcomeItemLevelRecord(
  db: ScopedPrismaClient,
  propertyId: string,
  itemId: string,
  formData: FormData,
): Promise<ActionResult> {
  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level." };

  const item = await db.propertyWelcomeItem.findFirst({ where: { id: itemId, propertyId }, select: { id: true } });
  if (!item) return { error: "That item is no longer in the welcome pack." };

  await db.propertyWelcomeItem.update({ where: { id: item.id }, data: { band: bandToDb(band) } });
}
