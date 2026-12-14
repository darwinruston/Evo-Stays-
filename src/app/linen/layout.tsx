import { PendingButton } from "@/components/PendingButton";
import Link from "next/link";
import { requireLinen } from "@/lib/authz";
import { unreadNotificationCount } from "@/lib/notificationViews";
import { vapidPublicKey } from "@/lib/push";
import { AlertsPrompt } from "@/components/AlertsPrompt";
import { Avatar } from "@/components/Avatar";
import { BellIcon } from "@/components/Icons";
import { EvoTick } from "@/components/EvoTick";
import { WelcomeTour } from "@/components/WelcomeTour";
import { button } from "@/lib/ui";
import { logoutAction } from "../logout/actions";

// The linen company's own area: phone-first, a header and nothing else. It
// has no menu because it has one page.
export default async function LinenLayout({ children }: { children: React.ReactNode }) {
  const { session, db } = await requireLinen();
  const unread = await unreadNotificationCount(db, session.user.id);
  const me = await db.user.findUnique({ where: { id: session.user.id }, select: { name: true, photoPath: true, tourSeenAt: true } });

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-t-[3px] border-b border-t-teal-600 border-b-black/5 bg-background/80 backdrop-blur-md">
        <nav className="relative flex items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <Link href="/linen" aria-label="Evo Stays home" className="shrink-0">
            <EvoTick className="h-6 w-auto" />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/linen/notifications"
              aria-label={unread > 0 ? `Alerts, ${unread} unread` : "Alerts"}
              className="relative flex h-9 w-9 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-black/5 hover:text-zinc-950"
            >
              <BellIcon className="h-5 w-5" />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-teal-700 px-1.5 text-xs font-medium text-white">
                  {unread}
                </span>
              )}
            </Link>
            <Link
              href="/linen/profile"
              aria-label="Profile"
              className="flex items-center rounded-full p-0.5 transition-shadow hover:ring-2 hover:ring-black/10"
            >
              <Avatar name={me?.name ?? session.user.name ?? "Profile"} photoPath={me?.photoPath ?? null} size={32} />
            </Link>
            <form action={logoutAction}>
              <PendingButton className={button("secondary", "sm")}>
                Sign out
              </PendingButton>
            </form>
          </div>
        </nav>
      </header>
      <main className="mx-auto max-w-md px-4 pt-6 pb-[calc(3rem+env(safe-area-inset-bottom))] md:max-w-3xl lg:max-w-none lg:px-10 lg:pt-10">
        {children}
      </main>
      {!session.user.impersonatedBy && <AlertsPrompt publicKey={vapidPublicKey()} />}
      {me && !me.tourSeenAt && !session.user.impersonatedBy && (
        <WelcomeTour organizationId={session.user.organizationId} role="LINEN" autoOpen />
      )}
    </div>
  );
}
