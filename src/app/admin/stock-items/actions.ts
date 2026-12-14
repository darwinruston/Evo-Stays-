"use server";

import type { ActionResult } from "@/lib/actionResult";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/authz";
import { assertModule } from "@/lib/modules";
import { logAudit } from "@/lib/audit";
import { AMENITY_COLUMNS, propertiesWithout } from "@/lib/stockApply";
import { bandToDb, isStockLevelBand } from "@/lib/stock";
// prisma (the raw client) is used once below, deliberately -- see the
// comment on deleteStockItem.

function str(formData: FormData, key: string): string | null {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed === "" ? null : trimmed;
}

export async function createStockItem(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  await assertModule(session.user.organizationId, "stock");

  const name = str(formData, "name");
  if (!name) return { error: "Enter a name." };

  await db.stockItem.create({
    data: { organizationId: session.user.organizationId, name },
  });

  revalidatePath("/admin/stock-items");
  redirect("/admin/stock-items");
}

// Puts one item on several properties at once, for one just added to the list.
// Properties that already have it keep the level they are at.
export async function applyStockItem(itemId: string, formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();
  await assertModule(session.user.organizationId, "stock");

  const band = formData.get("band");
  if (typeof band !== "string" || !isStockLevelBand(band)) return { error: "Pick a level." };
  const ticked = formData.getAll("propertyId").filter((v): v is string => typeof v === "string");
  if (ticked.length === 0) return { error: "Tick at least one property." };

  const item = await db.stockItem.findUnique({
    where: { id: itemId },
    select: { name: true, active: true, levels: { select: { propertyId: true } } },
  });
  if (!item) return { error: "That item no longer exists." };
  if (!item.active) return { error: "That item is switched off. Make it active first." };

  // Only this company's properties come back, whatever ids were sent.
  const properties = await db.property.findMany({
    where: { id: { in: ticked } },
    select: { id: true, ...AMENITY_COLUMNS },
  });
  const wanted = propertiesWithout(item, properties);

  if (wanted.length > 0) {
    await db.propertyStockLevel.createMany({
      data: wanted.map((p) => ({
        organizationId: session.user.organizationId,
        propertyId: p.id,
        stockItemId: itemId,
        band: bandToDb(band),
      })),
      skipDuplicates: true,
    });
    await logAudit(db, {
      actorId: session.user.id,
      entityType: "StockItem",
      entityId: itemId,
      summary: `Added "${item.name}" to ${wanted.length} ${wanted.length === 1 ? "property" : "properties"}`,
    });
  }

  revalidatePath("/admin/stock-items");
  revalidatePath("/admin/stock");
  revalidatePath("/admin/properties", "layout");
  redirect(`/admin/stock-items?added=${itemId}&count=${wanted.length}`);
}

export async function updateStockItem(id: string, formData: FormData): Promise<ActionResult> {
  const { db } = await requireStaff();

  const name = str(formData, "name");
  if (!name) return { error: "Enter a name." };

  await db.stockItem.update({
    where: { id },
    data: {
      name,
      active: formData.get("active") === "on",
    },
  });

  revalidatePath("/admin/stock-items");
  redirect("/admin/stock-items");
}

export async function deleteStockItem(id: string): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  // An item with usage history stays as a record of what was actually
  // counted on real visits -- deleting it would rewrite that history out
  // from under every clean it was recorded against. Mark it inactive
  // instead, same as Service in the sibling app.
  const used = await db.stockUsageLog.findFirst({ where: { stockItemId: id }, select: { id: true } });
  if (used) {
    return {
      error: "This item has recorded usage on past cleans, so it can't be deleted. Mark it inactive instead.",
    };
  }

  // No usage yet, but it may still be configured as a par level somewhere --
  // that's fine to remove along with it, nothing to lose. Needs the two
  // deletes atomic with each other, which the scoped `db` extension can't
  // provide (see the matching comment in admin/invoices/actions.ts's
  // adjustInvoiceLineHours) -- falls back to the raw client's own
  // $transaction, setting the RLS session variable by hand.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${session.user.organizationId}, TRUE)`;
    await tx.propertyStockLevel.deleteMany({ where: { stockItemId: id } });
    await tx.stockItem.delete({ where: { id } });
  });

  revalidatePath("/admin/stock-items");
  redirect("/admin/stock-items");
}
