import Link from "next/link";
import { requireCleaner } from "@/lib/authz";
import { getOrgModules } from "@/lib/modules";
import { vapidPublicKey } from "@/lib/push";
import { AlertsPrompt } from "@/components/AlertsPrompt";
import { EvoTick } from "@/components/EvoTick";
import { NavMenu } from "@/components/NavMenu";
import { WelcomeTour } from "@/components/WelcomeTour";
import { unreadNotificationCount } from "@/lib/notificationViews";
import { logoutAction } from "../logout/actions";

// Phone-first: this area is used on site, mid-turnaround.
const NAV = [
  { href: "/cleaner", label: "My cleans" },
  { href: "/cleaner/calendar", label: "Calendar" },
  { href: "/cleaner/properties", label: "Properties" },
  { href: "/cleaner/laundry", label: "Laundry" },
];

export default async function CleanerLayout({ children }: { children: React.ReactNode }) {
  const { session, db } = await requireCleaner();
  const unread = await unreadNotificationCount(db, session.user.id);
  const modules = await getOrgModules(session.user.organizationId);
  const me = await db.user.findUnique({ where: { id: session.user.id }, select: { name: true, photoPath: true, tourSeenAt: true, canDelegate: true } });
  const reminder = await db.notification.findFirst({
    where: { userId: session.user.id, kind: "ALERTS_REMINDER" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const items = [...NAV.filter((item) => item.href !== "/cleaner/laundry" || modules.laundry), ...(me?.canDelegate ? [{ href: "/cleaner/team", label: "My staff" }] : []), { href: "/cleaner/notifications", icon: "bell" as const, label: "Notifications", count: unread, countLabel: "unread" }, { href: "/cleaner/profile", label: "Profile", avatar: { name: me?.name ?? session.user.name ?? "Profile", photoPath: me?.photoPath ?? null } }];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-t-[3px] border-b border-t-teal-600 border-b-black/5 bg-background/80 backdrop-blur-md">
        <nav className="relative flex items-center gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <Link href="/cleaner" aria-label="Evo Stays home" className="shrink-0">
            <EvoTick className="h-6 w-auto" />
          </Link>
          <NavMenu items={items} logoutAction={logoutAction} />
        </nav>
      </header>
      {/* Extra bottom padding, on top of the phone's own safe-area inset
          (real on a notched/gesture-bar phone now that layout.tsx declares
          viewport-fit=cover; 0 everywhere else) -- without it the last
          button on a page sat right at the screen edge, where a tap can
          land on the browser's own address/tab bar revealing itself
          instead of the button underneath it. This area is used one-handed
          mid-clean, so that's the button that matters most. */}
      <main className="mx-auto max-w-md px-4 pt-6 pb-[calc(3rem+env(safe-area-inset-bottom))] md:max-w-3xl lg:max-w-none lg:px-10 lg:pt-10">
        {children}
      </main>
      {!session.user.impersonatedBy && <AlertsPrompt publicKey={vapidPublicKey()} remindedAt={reminder?.createdAt.getTime()} />}
      {/* Opens by itself for a new cleaner. An admin looking in here has their
          own tour in the office pages. */}
      {me && !me.tourSeenAt && session.user.role === "CLEANER" && !session.user.impersonatedBy && (
        <WelcomeTour organizationId={session.user.organizationId} role="CLEANER" autoOpen />
      )}
    </div>
  );
}
