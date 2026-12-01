"use client";

import { useOptimistic, useTransition } from "react";
import { usePathname } from "next/navigation";
import { InfoTooltip } from "@/components/InfoTooltip";

// The pages that follow the chosen areas. The bar shows only on these, so it
// never suggests it is filtering something it isn't.
const AREA_PAGES = new Set([
  "/admin",
  "/admin/properties",
  "/admin/issues",
  "/admin/cleans",
  "/admin/cleans/calendar",
  "/admin/stock",
  "/admin/safety",
  "/admin/team/tasks",
]);

// "Show: All, Birmingham, London, Sussex". Tap areas on and off; the choice is
// remembered on the person's login, on every device.
export function AreaBar({
  areas,
  selected,
  save,
}: {
  areas: string[];
  selected: string[];
  save: (areas: string[]) => Promise<void>;
}) {
  const pathname = usePathname();
  const [chosen, setChosen] = useOptimistic(selected);
  const [pending, startTransition] = useTransition();

  if (areas.length === 0 || !AREA_PAGES.has(pathname)) return null;

  function choose(next: string[]) {
    startTransition(async () => {
      setChosen(next);
      await save(next);
    });
  }

  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-sm transition-colors ${
      on ? "border-teal-700 bg-teal-700 text-white" : "border-black/10 text-zinc-600 hover:bg-black/5"
    }`;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Areas shown" aria-busy={pending}>
      <span className="flex items-center gap-1.5 text-xs text-zinc-500">
        Areas
        <InfoTooltip text="Choose the areas you look after and the cleans, issues, stock, safety checks and tasks for everywhere else are put out of the way. Properties with no area yet always show. It only changes your own view." />
      </span>
      <button type="button" aria-pressed={chosen.length === 0} onClick={() => choose([])} className={chip(chosen.length === 0)}>
        All
      </button>
      {areas.map((area) => {
        const on = chosen.includes(area);
        return (
          <button
            key={area}
            type="button"
            aria-pressed={on}
            onClick={() => choose(on ? chosen.filter((a) => a !== area) : [...chosen, area])}
            className={chip(on)}
          >
            {area}
          </button>
        );
      })}
    </div>
  );
}
