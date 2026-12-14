import Link from "next/link";
import { PendingButton } from "@/components/PendingButton";
import { InfoTooltip } from "@/components/InfoTooltip";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { emailConfigured } from "@/lib/email";
import { formatScheduledFor } from "@/lib/schedule";
import { button, card } from "@/lib/ui";
import { markAllNotificationsRead, markSectionRead, setEmailNotifications } from "@/app/notifications/actions";
import { unreadBySection, unreadNotificationCount } from "@/lib/notificationViews";
import { NOTIFICATION_SECTIONS, kindsIn, type NotificationSection } from "@/lib/notificationSections";
import { vapidPublicKey } from "@/lib/push";
import { PushToggle } from "@/components/PushToggle";

// How far back the list goes. Notifications are "what changed that affects
// you" -- nobody scrolls back through months of them, and older ones are
// still in the Activity log for anything that needs digging up.
const LIST_LIMIT = 50;

// The whole Notifications page body, shared by every area's page. The office's
// is split into sections (see src/lib/notificationSections.ts); cleaners and
// linen companies get few enough kinds for one list.
export async function NotificationsView({
  db,
  userId,
  emptyText = "Nothing yet. You'll see changes to your cleans here as they happen.",
  section,
  gone = false,
}: {
  db: ScopedPrismaClient;
  userId: string;
  emptyText?: string;
  // The section being shown, where the page has them.
  section?: NotificationSection;
  // Sent back here because what a notification was about can't be opened.
  gone?: boolean;
}) {
  const shown = NOTIFICATION_SECTIONS.find((s) => s.key === section);
  const [notifications, user, unreadTotal, unreadIn] = await Promise.all([
    db.notification.findMany({
      // Each section has its own limit, so a busy one cannot crowd out another.
      where: { userId, ...(shown ? { kind: { in: kindsIn(shown.key) } } : {}) },
      orderBy: { createdAt: "desc" },
      take: LIST_LIMIT,
    }),
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { emailNotifications: true, email: true } }),
    // Counted across ALL of them, not just the LIST_LIMIT shown -- the same
    // number as the nav badge, so "Mark all as read" is always there to
    // clear it, even when the unread ones have scrolled out of the list.
    unreadNotificationCount(db, userId),
    shown ? unreadBySection(db, userId) : null,
  ]);
  const unread = shown && unreadIn ? unreadIn[shown.key] : unreadTotal;

  return (
    // On a wide screen the two settings sit to the side of the list.
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_auto_1fr]">
      <div className="flex items-center justify-between gap-4 lg:col-span-2">
        <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight sm:text-2xl">
          Notifications
          {shown && (
            <InfoTooltip text="Health and safety reminders are under Tasks. Problems reported at properties, including by the linen company, are under Issues." />
          )}
        </h1>
        {unread > 0 && (
          <form action={shown ? markSectionRead.bind(null, shown.key) : markAllNotificationsRead}>
            <PendingButton className={button("secondary", "sm")}>
              {shown ? "Mark these as read" : "Mark all as read"}
            </PendingButton>
          </form>
        )}
      </div>

      {/* First, so it isn't lost under a long list. */}
      <div className="lg:col-start-2 lg:row-start-2">
        <PushToggle publicKey={vapidPublicKey()} />
      </div>

      <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-span-2 lg:row-start-2">
        {shown && unreadIn && (
          <nav aria-label="Kinds of notification" className="border-b border-black/10">
            <ul className="-mb-px flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {NOTIFICATION_SECTIONS.map((s) => (
                <li key={s.key} className="shrink-0">
                  <Link
                    href={`?show=${s.key}`}
                    replace
                    aria-current={s.key === shown.key ? "page" : undefined}
                    className={`flex items-center gap-1.5 border-b-2 px-2 py-2.5 text-sm font-medium whitespace-nowrap transition-colors sm:px-3 ${
                      s.key === shown.key ? "border-teal-700 text-teal-900" : "border-transparent text-zinc-500 hover:text-zinc-900"
                    }`}
                  >
                    {s.label}
                    {unreadIn[s.key] > 0 && (
                      <span className="rounded-full bg-teal-700 px-1.5 text-xs leading-5 text-white">
                        {unreadIn[s.key] > 99 ? "99+" : unreadIn[s.key]}
                        <span className="sr-only"> unread</span>
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {gone && (
          <p role="status" className={card("border-l-4 border-amber-400 p-4 text-sm text-zinc-700")}>
            That one can no longer be opened. It may have been deleted, put on hold or given to someone else.
          </p>
        )}

        {notifications.length === 0 ? (
          <p className="text-sm text-zinc-600">{shown ? shown.empty : emptyText}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {notifications.map((n) => (
              <li key={n.id}>
                {/* A plain <a>, not <Link> -- see src/app/notifications/[id]/route.ts
                    for why prefetching this would be wrong. */}
                <a
                  href={`/notifications/${n.id}`}
                  className={card("flex items-start gap-3 p-4 transition-colors hover:bg-black/[0.02]")}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-zinc-900"}`}
                  />
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className={n.readAt ? "text-zinc-600" : "font-medium text-zinc-900"}>
                      {!n.readAt && <span className="sr-only">Unread: </span>}
                      {n.title}
                    </p>
                    {n.body && <p className="mt-0.5 text-sm text-zinc-500">{n.body}</p>}
                    <p className="mt-1 text-xs text-zinc-400">{formatScheduledFor(n.createdAt)}</p>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      <section className={card("flex flex-col gap-2 p-4 lg:col-start-2 lg:row-start-3")}>
        <h2 className="text-sm font-medium">Email</h2>
        {/* Always offered, even before SMTP is set up -- the default is on,
            so someone who doesn't want email can opt out ahead of time
            rather than finding out the day it's switched on. */}
        <form action={setEmailNotifications} className="flex flex-col gap-3">
          <label className="flex items-start gap-2 text-sm text-zinc-600">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={user.emailNotifications}
              className="mt-0.5 h-4 w-4 accent-teal-700"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">Also email these to {user.email}</span>
          </label>
          {!emailConfigured() && (
            <p className="text-xs text-zinc-500">
              Email isn&apos;t set up on this server yet. This takes effect once it is.
            </p>
          )}
          <PendingButton className={`w-fit ${button("secondary", "sm")}`}>
            Save
          </PendingButton>
        </form>
      </section>
    </div>
  );
}
