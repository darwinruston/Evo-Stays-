// The office's question where a guest looks to be staying on under a second
// booking: keep the clean, or remove it (see src/lib/stayOn.ts).

import Link from "next/link";
import type { Prisma } from "@prisma/client";
import type { ScopedPrismaClient } from "@/lib/prisma";
import { answerStayOn } from "@/app/admin/cleans/actions";
import { ActionForm } from "@/components/ActionForm";
import { InfoTooltip } from "@/components/InfoTooltip";
import { PendingButton } from "@/components/PendingButton";
import { propertyDisplayName } from "@/lib/address";
import { formatScheduledForWithDay } from "@/lib/schedule";
import { button, card } from "@/lib/ui";

const EXPLAINED =
  "Spotted by the same guest name on a booking ending and one starting the same day. Cleaners and linen companies do not see the clean until you choose. If the bookings change afterwards, a removed clean comes back by itself.";

type Sources = {
  syncedPmsReservation: { guestName: string | null } | null;
  syncedBookingEvent: { guestName: string | null } | null;
};

function guestOf(clean: Sources): string {
  return clean.syncedPmsReservation?.guestName ?? clean.syncedBookingEvent?.guestName ?? "The same guest";
}

function Choice({ cleanId }: { cleanId: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <ActionForm action={answerStayOn.bind(null, cleanId, "remove")}>
        <PendingButton className={button("primary", "sm")}>Remove clean</PendingButton>
      </ActionForm>
      <ActionForm action={answerStayOn.bind(null, cleanId, "keep")}>
        <PendingButton className={button("secondary", "sm")}>Keep clean</PendingButton>
      </ActionForm>
    </div>
  );
}

// Every question waiting, for the office's home and cleans pages. Nothing at
// all when there are none.
export async function StayOnQuestions({
  db,
  property,
}: {
  db: ScopedPrismaClient;
  property?: Prisma.PropertyWhereInput;
}) {
  const cleans = await db.clean.findMany({
    where: { stayOn: "ASK", status: "PENDING", property },
    orderBy: { scheduledFor: "asc" },
    include: {
      property: { select: { nickname: true, name: true, address: true } },
      syncedPmsReservation: { select: { guestName: true } },
      syncedBookingEvent: { select: { guestName: true } },
    },
  });
  if (cleans.length === 0) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
        Same guest staying on? ({cleans.length})
        <InfoTooltip text={EXPLAINED} />
      </h2>
      <ul className="flex flex-col gap-2">
        {cleans.map((c) => (
          <li key={c.id} className={card("flex flex-wrap items-center justify-between gap-3 border-l-4 border-amber-400 p-4")}>
            <Link href={`/admin/cleans/${c.id}`} className="min-w-0 hover:underline">
              <span className="block truncate font-medium">{propertyDisplayName(c.property)}</span>
              <span className="block text-sm text-zinc-600">
                {c.scheduledFor ? formatScheduledForWithDay(c.scheduledFor) : "Not scheduled"} · {guestOf(c)} is booked
                again from that day
              </span>
            </Link>
            <Choice cleanId={c.id} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// The same question on the clean's own page, and the way back once removed.
export function StayOnNotice({ clean }: { clean: Sources & { id: string; stayOn: string; status: string } }) {
  if (clean.stayOn === "ASK" && clean.status === "PENDING") {
    return (
      <div className={card("flex flex-col gap-3 border-l-4 border-amber-400 p-4")}>
        <div>
          <h2 className="flex items-center gap-2 font-medium">
            Same guest staying on?
            <InfoTooltip text={EXPLAINED} />
          </h2>
          <p className="mt-0.5 text-sm text-zinc-600">
            {guestOf(clean)} has a booking ending this day and another starting, so they may not be checking out.
          </p>
        </div>
        <Choice cleanId={clean.id} />
      </div>
    );
  }
  if (clean.stayOn === "REMOVED" && clean.status === "CANCELLED") {
    return (
      <div className={card("flex flex-wrap items-center justify-between gap-3 p-4")}>
        <p className="text-sm text-zinc-600">Removed because the same guest is staying on.</p>
        <ActionForm action={answerStayOn.bind(null, clean.id, "restore")}>
          <PendingButton className={button("secondary", "sm")}>Put the clean back</PendingButton>
        </ActionForm>
      </div>
    );
  }
  return null;
}
