// Whether the thing a notification points at can still be opened by the person
// following it. Notifications outlive what they are about: a clean gets
// deleted or handed to someone else, and following the old notice would end on
// "Page not found".

import type { ScopedPrismaClient } from "@/lib/prisma";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";

// One record's own page (or its edit page), not a list, calendar or "new" form.
function idIn(href: string, area: string): string | null {
  const match = new RegExp(`^${area}/([^/?#]+)(?:/edit)?(?:[?#]|$)`).exec(href);
  const id = match?.[1];
  return id && !["new", "calendar", "areas", "mine"].includes(id) ? id : null;
}

export async function noticeTargetExists(db: ScopedPrismaClient, userId: string, href: string): Promise<boolean> {
  const select = { id: true } as const;

  let id = idIn(href, "/cleaner/cleans");
  // The same test the cleaner's own clean page makes.
  if (id) return !!(await db.clean.findFirst({ where: { id, assignedToId: userId, ...SHOWN_TO_CLEANERS }, select }));

  id = idIn(href, "/admin/cleans");
  if (id) return !!(await db.clean.findFirst({ where: { id }, select }));

  id = idIn(href, "/admin/issues");
  if (id) return !!(await db.issue.findFirst({ where: { id }, select }));

  id = idIn(href, "/admin/team/tasks");
  if (id) return !!(await db.task.findFirst({ where: { id }, select }));

  id = idIn(href, "/admin/properties");
  if (id) return !!(await db.property.findFirst({ where: { id }, select }));

  return true;
}
