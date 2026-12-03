import type { ScopedPrismaClient } from "@/lib/prisma";
import { sectionOf, type NotificationSection } from "@/lib/notificationSections";

// Which area's Notifications page a user reads -- the same split "/" uses to
// route a signed-in user (see src/app/page.tsx). Takes a plain string since
// that's how the session carries the role (see src/types/next-auth.d.ts).
export function notificationsHref(role: string): string {
  if (role === "CLEANER") return "/cleaner/notifications";
  if (role === "LINEN") return "/linen/notifications";
  return "/admin/notifications";
}

// How many are unread under each section of the office's Notifications page.
export async function unreadBySection(db: ScopedPrismaClient, userId: string): Promise<Record<NotificationSection, number>> {
  const unread = await db.notification.findMany({ where: { userId, readAt: null }, select: { kind: true } });
  const counts: Record<NotificationSection, number> = { cleans: 0, tasks: 0, issues: 0 };
  for (const n of unread) counts[sectionOf(n.kind)]++;
  return counts;
}

// For the nav badge in both area layouts.
export function unreadNotificationCount(db: ScopedPrismaClient, userId: string): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}
