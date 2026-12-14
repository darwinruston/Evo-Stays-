"use client";

import { useState } from "react";
import { badge, button, card, inputCompact } from "@/lib/ui";

export type TickableProperty = {
  id: string;
  name: string;
  address: string;
  client: string;
  area: string | null;
};

// Find some properties and tick them. Searching only hides rows: anything
// already ticked stays ticked, so a set can be gathered up over several
// searches. Sits inside a form, which receives each ticked "propertyId".
export function PropertyTickList({
  properties,
  ticked,
  onTick,
}: {
  properties: TickableProperty[];
  ticked: Set<string>;
  onTick: (ids: string[], on: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (p: TickableProperty) => {
    const text = `${p.name} ${p.address} ${p.client} ${p.area ?? "no area"}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const shown = properties.filter(matches);
  const allShownTicked = shown.length > 0 && shown.every((p) => ticked.has(p.id));

  return (
    <>
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        // Enter here means "I have finished typing", not "save".
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        aria-label="Search properties"
        placeholder="Search by town, postcode, name or client"
        className={inputCompact}
      />
      <div className="flex items-center justify-between gap-3 text-sm text-zinc-500">
        <span>
          {shown.length} of {properties.length} shown
        </span>
        <button
          type="button"
          disabled={shown.length === 0}
          onClick={() =>
            onTick(
              shown.map((p) => p.id),
              !allShownTicked,
            )
          }
          className={button("ghost", "sm")}
        >
          {allShownTicked ? "Untick these" : "Tick all shown"}
        </button>
      </div>

      <ul className={card("grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] overflow-hidden")}>
        {properties.map((p) => (
          <li key={p.id} hidden={!matches(p)} className="border-b border-black/5">
            <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
              <input
                type="checkbox"
                name="propertyId"
                value={p.id}
                checked={ticked.has(p.id)}
                onChange={(e) => onTick([p.id], e.target.checked)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{p.name}</span>
                <span className="block text-xs text-zinc-500">
                  {p.address} · {p.client}
                </span>
              </span>
              {p.area && <span className={`shrink-0 ${badge("neutral")}`}>{p.area}</span>}
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

// The bar of buttons under a tick list: stays in reach at the foot of the
// screen however long the list.
export const TICK_FOOTER =
  "sticky bottom-[calc(0.5rem+env(safe-area-inset-bottom))] flex flex-col gap-2 p-3 ring-1 ring-black/10";
