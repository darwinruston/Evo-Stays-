import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/authz";
import { NotificationsView } from "@/components/NotificationsView";
import { unreadBySection } from "@/lib/notificationViews";
import { NOTIFICATION_SECTIONS, isNotificationSection } from "@/lib/notificationSections";

export const metadata = { title: "Notifications" };

export default async function AdminNotificationsPage({ searchParams }: { searchParams: Promise<{ show?: string; gone?: string }> }) {
  const { session, db } = await requireStaff();
  const { show, gone } = await searchParams;

  // Arriving without a section opens the first with something unread. It goes
  // into the address, so marking things read does not move you elsewhere.
  if (!isNotificationSection(show)) {
    const unread = await unreadBySection(db, session.user.id);
    const first = NOTIFICATION_SECTIONS.find((s) => unread[s.key] > 0) ?? NOTIFICATION_SECTIONS[0];
    redirect(`/admin/notifications?show=${first.key}`);
  }

  return <NotificationsView db={db} userId={session.user.id} section={show} gone={gone === "1"} />;
}
