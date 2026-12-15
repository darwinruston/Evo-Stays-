"use client";

import { useEffect, useState } from "react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { formatMinutes, standardMinutes } from "@/lib/billedHours";
import { teamLabel } from "@/lib/teamSize";
import { button, inputCompact } from "@/lib/ui";

// At check-out, for a cleaner the office has switched this on for: how long
// everyone has been there, and a way to lower it. Nothing is sent unless the
// boxes are opened, so leaving it alone keeps the standard hours.
export function HoursCheck({ arrivedAt, teamSize }: { arrivedAt: number; teamSize: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState<{ hours: number; minutes: number } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const total = standardMinutes(new Date(arrivedAt), new Date(now), teamSize);
  const onSite = standardMinutes(new Date(arrivedAt), new Date(now), 1);

  return (
    <div className="flex flex-col gap-2 border-b border-black/5 pb-4">
      <h2 className="flex items-center gap-1.5 text-sm font-medium">
        Hours for this clean
        <InfoTooltip text="Paid time is everyone's time added together, so two of you for 1h 30m is 3h. If somebody was away from the property for a while, lower it. It can only go down from this figure, and the office can see any change." />
      </h2>
      <p className="text-sm text-zinc-600">
        You have been here {formatMinutes(onSite)}.{" "}
        {teamSize > 1 ? `With ${teamLabel(teamSize).toLowerCase()} that is ` : "That is "}
        <span className="font-medium text-zinc-900">{formatMinutes(total)}</span> paid.
        {!open && (
          <>
            {" "}
            <button
              type="button"
              onClick={() => setOpen({ hours: Math.floor(total / 60), minutes: total % 60 })}
              className="underline underline-offset-2 hover:text-zinc-900"
            >
              Change
            </button>
          </>
        )}
      </p>
      {open && (
        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Hours
              <input
                name="billedHours"
                type="number"
                inputMode="numeric"
                min={0}
                max={99}
                defaultValue={open.hours}
                className={`${inputCompact} w-20`}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Minutes
              <input
                name="billedMins"
                type="number"
                inputMode="numeric"
                min={0}
                max={59}
                defaultValue={open.minutes}
                className={`${inputCompact} w-20`}
              />
            </label>
            <button type="button" onClick={() => setOpen(null)} className={button("ghost", "sm")}>
              Cancel
            </button>
          </div>
          <p className="text-xs text-zinc-500">Everyone&apos;s time added together.</p>
        </div>
      )}
    </div>
  );
}
