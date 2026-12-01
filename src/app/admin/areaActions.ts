"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/authz";
import { listAreas } from "@/lib/areas";

// Which areas the signed-in person wants to see, and whether their own list is
// switched on. Neither means everywhere. Only ever changes their own view.
export async function saveView(areas: string[], myList: boolean): Promise<void> {
  const { session, db } = await requireStaff();
  const known = await listAreas(db);
  // updateMany, so that support staff looking at a company (whose own login
  // isn't one of its users) change nothing rather than hitting an error.
  await db.user.updateMany({
    where: { id: session.user.id },
    data: { viewAreas: known.filter((a) => Array.isArray(areas) && areas.includes(a)), viewMyList: myList === true },
  });
  revalidatePath("/admin", "layout");
}
