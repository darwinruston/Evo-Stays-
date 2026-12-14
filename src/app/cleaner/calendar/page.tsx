import { PendingButton } from "@/components/PendingButton";
import { ActionForm } from "@/components/ActionForm";
import Link from "next/link";
import { requireCleaner } from "@/lib/authz";
import { propertyDisplayName } from "@/lib/address";
import { CLEAN_STATUS_LABELS } from "@/lib/cleans";
import { buildMonthGrid, toIsoDate, formatScheduledForWithDay } from "@/lib/schedule";
import { button, card } from "@/lib/ui";
import { blockDay, unblockDay } from "../actions";
import { currentRegion } from "@/lib/region";
import { MONTH_LABELS, WEEKDAY_LABELS, monthParam, parseMonth } from "@/lib/calendarMonth";
import { SHOWN_TO_CLEANERS } from "@/lib/cleanVisibility";

export const metadata = { title: "Calendar" };

// The cleaner's own schedule -- a month grid to see the shape of the month at
// a glance, plus a day agenda below for the actual list. Only ever this
// signed-in cleaner's own cleans.
export default async function CleanerCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; day?: string }>;
}) {
  const { session, db } = await requireCleaner();
  const { month: monthParamRaw, day: dayParamRaw } = await searchParams;
  const { year, monthIndex0 } = parseMonth(monthParamRaw);

  const grid = buildMonthGrid(year, monthIndex0);
  const gridStart = grid[0].date;
  const gridEnd = new Date(grid[41].date);
  gridEnd.setDate(gridEnd.getDate() + 1);

  const todayIso = toIsoDate(new Date());
  const selectedIso =
    dayParamRaw && /^\d{4}-\d{2}-\d{2}$/.test(dayParamRaw) ? dayParamRaw : todayIso;

  const [cleans, blockedDays] = await Promise.all([
    db.clean.findMany({
      where: {
        assignedToId: session.user.id,
        ...SHOWN_TO_CLEANERS,
        scheduledFor: { gte: gridStart, lt: gridEnd },
      },
      include: { property: { select: { nickname: true, name: true, address: true } } },
      orderBy: { scheduledFor: "asc" },
    }),
    db.cleanerUnavailability.findMany({
      where: { cleanerId: session.user.id, date: { gte: gridStart, lt: gridEnd } },
    }),
  ]);

  const byDay = new Map<string, typeof cleans>();
  for (const c of cleans) {
    const iso = toIsoDate(c.scheduledFor!);
    const list = byDay.get(iso) ?? [];
    list.push(c);
    byDay.set(iso, list);
  }
  const selected = byDay.get(selectedIso) ?? [];
  // Work on the selected day that someone would have to cover.
  const stillToDo = selectedIso >= todayIso ? selected.filter((c) => c.status === "PENDING").length : 0;

  const blockedByDay = new Map(blockedDays.map((b) => [toIsoDate(b.date), b]));
  const selectedBlocked = blockedByDay.get(selectedIso) ?? null;

  const [selYear, selMonth, selDay] = selectedIso.split("-").map(Number);
  const selectedDateLabel =
    selectedIso === todayIso
      ? "Today"
      : new Date(selYear, selMonth - 1, selDay).toLocaleDateString(currentRegion().locale, {
          weekday: "long",
          day: "numeric",
          month: "long",
        });

  const prevMonth = new Date(year, monthIndex0 - 1, 1);
  const nextMonth = new Date(year, monthIndex0 + 1, 1);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <Link
          href={`/cleaner/calendar?month=${monthParam(prevMonth.getFullYear(), prevMonth.getMonth())}`}
          className={button("secondary", "sm")}
          aria-label="Previous month"
        >
          ←
        </Link>
        <h1 className="text-lg font-semibold tracking-tight">
          {MONTH_LABELS[monthIndex0]} {year}
        </h1>
        <Link
          href={`/cleaner/calendar?month=${monthParam(nextMonth.getFullYear(), nextMonth.getMonth())}`}
          className={button("secondary", "sm")}
          aria-label="Next month"
        >
          →
        </Link>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]">
        <div>
          <div>
            <div className="grid grid-cols-7 text-center text-xs text-zinc-500">
              {WEEKDAY_LABELS.map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {grid.map(({ date, iso, inCurrentMonth }) => {
                const dayCleans = byDay.get(iso) ?? [];
                const isToday = iso === todayIso;
                const isSelected = iso === selectedIso;
                const isBlocked = blockedByDay.has(iso);
                return (
                  <Link
                    key={iso}
                    href={`/cleaner/calendar?month=${monthParam(year, monthIndex0)}&day=${iso}`}
                    className={
                      "flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border text-sm transition-colors " +
                      (isSelected
                        ? "border-teal-700 bg-teal-700 text-white"
                        : isToday
                          ? "border-black/25 font-medium"
                          : isBlocked
                            ? "border-black/[0.06] bg-black/[0.04] text-zinc-400"
                            : "border-black/[0.06]") +
                      (inCurrentMonth ? "" : " opacity-30")
                    }
                  >
                    <span>{date.getDate()}</span>
                    {dayCleans.length > 0 ? (
                      <span
                        className={"h-1.5 w-1.5 rounded-full " + (isSelected ? "bg-white" : "bg-teal-600")}
                      />
                    ) : (
                      isBlocked && (
                        <span
                          className={"h-1.5 w-1.5 rounded-full " + (isSelected ? "bg-white/60" : "bg-zinc-400")}
                        />
                      )
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-zinc-500">{selectedDateLabel}</h2>
          {selected.length === 0 ? (
            <p className="text-sm text-zinc-600">Nothing scheduled this day.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {selected.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/cleaner/cleans/${c.id}?from=calendar&month=${monthParam(year, monthIndex0)}&day=${selectedIso}`}
                    className="flex flex-col gap-1 rounded-lg border border-black/[0.06] bg-surface p-3.5 transition-colors hover:border-black/10"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium">{propertyDisplayName(c.property)}</span>
                      <span className="shrink-0 text-xs text-zinc-500">
                        {CLEAN_STATUS_LABELS[c.status]}
                      </span>
                    </div>
                    <span className="text-sm text-zinc-600">
                      {formatScheduledForWithDay(c.scheduledFor!)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {selectedBlocked ? (
            <div className={card("flex items-center justify-between gap-3 p-3.5")}>
              <p className="text-sm text-zinc-600">
                You&apos;ve marked this day unavailable.
                {stillToDo > 0 &&
                  ` Your ${stillToDo === 1 ? "clean stays" : "cleans stay"} on your list until the office moves ${stillToDo === 1 ? "it" : "them"}.`}
              </p>
              <form action={unblockDay.bind(null, selectedBlocked.id)}>
                <PendingButton className={button("secondary", "sm")}>
                  Unblock
                </PendingButton>
              </form>
            </div>
          ) : (
            <ActionForm action={blockDay} className="flex flex-col items-start gap-2">
              <input type="hidden" name="date" value={selectedIso} />
              {stillToDo > 0 && (
                <p className="text-xs text-zinc-500">
                  You have {stillToDo === 1 ? "a clean" : "cleans"} this day. If you block it, the office is told.
                </p>
              )}
              <PendingButton className={button("secondary", "sm")}>
                Block this day
              </PendingButton>
            </ActionForm>
          )}
        </div>
      </div>
    </div>
  );
}
