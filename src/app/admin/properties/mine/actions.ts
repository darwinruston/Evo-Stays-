"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import type { ActionResult } from "@/lib/actionResult";

// Saves the signed-in person's own list of properties and shows exactly that.
// Area buttons can then be added on top. Saving an empty list does away with it.
export async function saveMyList(formData: FormData): Promise<ActionResult> {
  const { session, db } = await requireStaff();

  const ids = formData.getAll("propertyId").filter((v): v is string => typeof v === "string");
  // Only the company's own: the scoped client can't see anyone else's.
  const properties = await db.property.findMany({ where: { id: { in: ids } }, select: { id: true } });

  // updateMany: see saveView in src/app/admin/areaActions.ts.
  await db.user.updateMany({
    where: { id: session.user.id },
    data: {
      viewPropertyIds: properties.map((p) => p.id),
      viewMyList: properties.length > 0,
      viewAreas: [],
    },
  });

  revalidatePath("/admin", "layout");
  redirect("/admin/properties");
}
