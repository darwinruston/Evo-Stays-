import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { scopedDb, type ScopedPrismaClient } from "@/lib/prisma";
import { AREA_MAX } from "@/lib/areas.shared";

// Property areas: a company that covers a lot of ground puts each property in
// a patch ("Sussex", "London"), and each person in the office chooses which
// patches they see. The choice only tidies their own view. It is not a
// permission: every property is still open to every member of staff.

// Every area in use, alphabetically.
export async function listAreas(db: ScopedPrismaClient, among: Prisma.PropertyWhereInput = {}): Promise<string[]> {
  const rows = await db.property.findMany({
    where: { AND: [among, { area: { not: null } }] },
    distinct: ["area"],
    select: { area: true },
  });
  return rows.map((r) => r.area!).sort((a, b) => a.localeCompare(b));
}

// A typed area name made tidy, taking the spelling already in use so that
// "sussex " doesn't become a second area beside "Sussex". Null when blank.
export function areaName(raw: unknown, existing: string[]): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim().slice(0, AREA_MAX).trim();
  if (!name) return null;
  return existing.find((a) => a.toLowerCase() === name.toLowerCase()) ?? name;
}

export type AreaView = {
  areas: string[];
  // The areas this person has chosen. Empty means everywhere.
  selected: string[];
  // Add to a query on properties, or on anything that belongs to one
  // (property: view.property). Matches everything when nothing is chosen.
  property: Prisma.PropertyWhereInput;
};

// Cached for the request: the layout and the page both ask.
export const getAreaView = cache(async (organizationId: string, userId: string): Promise<AreaView> => {
  const db = scopedDb(organizationId);
  const [areas, user] = await Promise.all([
    listAreas(db),
    db.user.findUnique({ where: { id: userId }, select: { viewAreas: true } }),
  ]);
  // A chosen area that has since been renamed or emptied is simply forgotten.
  const selected = areas.filter((a) => user?.viewAreas.includes(a));
  return {
    areas,
    selected,
    // A property nobody has put in an area yet always shows, so a newly
    // imported one can't go unnoticed.
    property: selected.length > 0 ? { OR: [{ area: { in: selected } }, { area: null }] } : {},
  };
});
