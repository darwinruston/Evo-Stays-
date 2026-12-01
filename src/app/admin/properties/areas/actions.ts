"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/authz";
import { areaName, followRenamedAreas, listAreas } from "@/lib/areas";
import type { ActionResult } from "@/lib/actionResult";

// Puts the ticked properties in an area, or takes them out of theirs.
export async function setPropertyAreas(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const ids = formData.getAll("propertyId").filter((v): v is string => typeof v === "string");
  if (ids.length === 0) return { error: "Tick at least one property." };

  const clearing = formData.get("intent") === "clear";
  // Spelt as the other properties already spell it. The ticked ones are left
  // out, so re-doing all of an area can correct its capitals.
  const area = clearing ? null : areaName(formData.get("area"), await listAreas(db, { id: { notIn: ids } }));
  if (!clearing && !area) return { error: "Type the name of the area." };

  // Only the company's own: the scoped client can't see anyone else's.
  const properties = await db.property.findMany({ where: { id: { in: ids } }, select: { id: true, area: true } });
  await db.property.updateMany({ where: { id: { in: properties.map((p) => p.id) } }, data: { area } });
  await followRenamedAreas(
    db,
    properties.map((p) => p.area),
    area,
  );
  await db.auditLog.createMany({
    data: properties.map((p) => ({
      organizationId: session.user.organizationId,
      actorId: session.user.id,
      entityType: "Property",
      entityId: p.id,
      summary: area ? `Area set to ${area}` : "Taken out of its area",
    })),
  });

  revalidatePath("/admin", "layout");
}
