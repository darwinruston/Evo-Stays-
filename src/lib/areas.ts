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

// A person's choice should only change when they change it, so renaming or
// merging an area carries it across. Call after properties have been moved from
// the areas in `from` to `to`: where nothing is left in an old area, whoever was
// watching it now watches the new one.
export async function followRenamedAreas(db: ScopedPrismaClient, from: (string | null)[], to: string | null): Promise<void> {
  if (!to) return;
  for (const old of new Set(from)) {
    if (!old || old === to) continue;
    if ((await db.property.count({ where: { area: old } })) > 0) continue;
    const watching = await db.user.findMany({
      where: { viewAreas: { has: old } },
      select: { id: true, viewAreas: true },
    });
    for (const user of watching) {
      await db.user.update({
        where: { id: user.id },
        data: { viewAreas: [...new Set(user.viewAreas.map((a) => (a === old ? to : a)))] },
      });
    }
  }
}
