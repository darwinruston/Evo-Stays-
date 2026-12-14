// The question asked after a property is added or imported: do you want all the
// relevant stock items on it? (see admin/properties/stock-setup)

import type { ScopedPrismaClient } from "@/lib/prisma";
import { getOrgModules } from "@/lib/modules";

// Where to ask, or null when there's nothing to ask: stock tracking is off, the
// catalogue is empty or nothing new was added.
export async function stockSetupPath(
  db: ScopedPrismaClient,
  organizationId: string,
  propertyIds: string[],
): Promise<string | null> {
  if (propertyIds.length === 0 || !(await getOrgModules(organizationId)).stock) return null;
  if ((await db.stockItem.count({ where: { active: true } })) === 0) return null;
  return `/admin/properties/stock-setup?ids=${propertyIds.map(encodeURIComponent).join(",")}`;
}

// Where to carry on to, answered either way: one property goes to its stock,
// several go back to the client they belong to.
export function afterStockSetupPath(properties: { id: string; clientId: string }[], added = 0): string {
  if (properties.length === 1) return `/admin/properties/${properties[0].id}?tab=checklist`;
  const clients = new Set(properties.map((p) => p.clientId));
  if (clients.size !== 1) return "/admin/properties";
  return `/admin/clients/${[...clients][0]}${added > 0 ? `?stocked=${added}` : ""}`;
}
