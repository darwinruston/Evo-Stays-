import { auth } from "@/auth";
import { scopedDb } from "@/lib/prisma";
import { notificationsHref } from "@/lib/notificationViews";
import { sectionOf } from "@/lib/notificationSections";
import { noticeTargetExists } from "@/lib/noticeTarget";
import { sameSiteRedirect } from "@/lib/sameSiteRedirect";

// Following a notification: mark it read, then land wherever it points. A
// GET rather than a server action so each notification (in the list, or an
// email's link back into the app) is a plain link. Linked with <a>, not
// <Link>, in NotificationList -- <Link> prefetches, which would mark every
// notification on screen as read just by showing it.
//
// Scoped to the caller: someone else's notification id simply doesn't
// match, and falls through to their own list rather than confirming it
// exists.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return sameSiteRedirect("/login");
  const db = scopedDb(session.user.organizationId);

  const { id } = await params;
  const notification = await db.notification.findFirst({
    where: { id, userId: session.user.id },
    select: { id: true, kind: true, href: true, readAt: true },
  });

  if (notification && !notification.readAt) {
    await db.notification.update({ where: { id: notification.id }, data: { readAt: new Date() } });
  }

  const list = notificationsHref(session.user.role);
  // href is only ever written by src/lib/notify.ts, but it's still checked
  // to be a same-site path rather than trusted -- an absolute or
  // protocol-relative value would make this an open redirect.
  const href = notification?.href;
  if (!notification || !href || !href.startsWith("/") || href.startsWith("//")) return sameSiteRedirect(list);

  if (!(await noticeTargetExists(db, session.user.id, href))) {
    const query = new URLSearchParams({ gone: "1" });
    // The office's list is in sections: go back to the one this came from.
    if (list.startsWith("/admin")) query.set("show", sectionOf(notification.kind));
    return sameSiteRedirect(`${list}?${query}`);
  }
  return sameSiteRedirect(href);
}
