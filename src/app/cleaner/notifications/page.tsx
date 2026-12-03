import { requireCleaner } from "@/lib/authz";
import { NotificationsView } from "@/components/NotificationsView";

export const metadata = { title: "Notifications" };

export default async function CleanerNotificationsPage({ searchParams }: { searchParams: Promise<{ gone?: string }> }) {
  const { session, db } = await requireCleaner();
  const { gone } = await searchParams;
  return <NotificationsView db={db} userId={session.user.id} gone={gone === "1"} />;
}
