"use client";

import { useOptimistic, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { InfoTooltip } from "@/components/InfoTooltip";

// The pages that follow the person's choice. The bar shows only on these, so it
// never suggests it is filtering something it isn't.
const VIEW_PAGES = new Set([
  "/admin",
  "/admin/properties",
  "/admin/issues",
  "/admin/cleans",
  "/admin/cleans/calendar",
  "/admin/stock",
  "/admin/safety",
  "/admin/team/tasks",
]);

type View = { areas: string[]; myList: boolean };

// "Show: All, London, Sussex, My list". Tap them on and off; the choice is
// remembered on the person's login, on every device.
export function AreaBar({
  areas,
  selected,
  listCount,
  myList,
  save,
}: {
  areas: string[];
  selected: string[];
  listCount: number;
  myList: boolean;
  save: (areas: string[], myList: boolean) => Promise<void>;
}) {
  const pathname = usePathname();
  const [view, setView] = useOptimistic<View>({ areas: selected, myList });
  const [pending, startTransition] = useTransition();

  // A company with no areas only sees this where properties are listed, as the
  // way in to building a list.
  const inUse = areas.length > 0 || listCount > 0;
  if (!VIEW_PAGES.has(pathname) || (!inUse && pathname !== "/admin/properties")) return null;

  function choose(next: View) {
    startTransition(async () => {
      setView(next);
      await save(next.areas, next.myList);
    });
  }

  const all = view.areas.length === 0 && !view.myList;
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-sm transition-colors ${
      on ? "border-teal-700 bg-teal-700 text-white" : "border-black/10 text-zinc-600 hover:bg-black/5"
    }`;

  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Properties shown" aria-busy={pending}>
      <span className="flex items-center gap-1.5 text-xs text-zinc-500">
        Show
        <InfoTooltip text="Choose areas, your own list of properties, or both, and everything else is put out of the way. It stays until you change it, and only changes your own view. With an area chosen, properties not yet in any area show too." />
      </span>
      <button type="button" aria-pressed={all} onClick={() => choose({ areas: [], myList: false })} className={chip(all)}>
        All
      </button>
      {areas.map((area) => {
        const on = view.areas.includes(area);
        return (
          <button
            key={area}
            type="button"
            aria-pressed={on}
            onClick={() =>
              choose({ ...view, areas: on ? view.areas.filter((a) => a !== area) : [...view.areas, area] })
            }
            className={chip(on)}
          >
            {area}
          </button>
        );
      })}
      {listCount > 0 && (
        <button
          type="button"
          aria-pressed={view.myList}
          onClick={() => choose({ ...view, myList: !view.myList })}
          className={chip(view.myList)}
        >
          My list ({listCount})
        </button>
      )}
      <Link href="/admin/properties/mine" className="px-1 py-1 text-sm text-teal-800 underline underline-offset-2">
        {listCount > 0 ? "Edit list" : "Make my own list"}
      </Link>
    </div>
  );
}
