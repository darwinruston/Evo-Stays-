"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import type { ActionResult } from "@/lib/actionResult";
import { AREA_MAX } from "@/lib/areas.shared";
import { badge, button, card, inputCompact } from "@/lib/ui";

export type AssignableProperty = {
  id: string;
  name: string;
  address: string;
  client: string;
  area: string | null;
};

// Find some properties, tick them, name their area. Searching only hides rows:
// anything already ticked stays ticked, so a patch can be gathered up over
// several searches.
export function AreaAssigner({
  properties,
  areas,
  save,
}: {
  properties: AssignableProperty[];
  areas: string[];
  save: (formData: FormData) => Promise<ActionResult>;
}) {
  const [search, setSearch] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState("");

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (p: AssignableProperty) => {
    const text = `${p.name} ${p.address} ${p.client} ${p.area ?? "no area"}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const shown = properties.filter(matches);
  const allShownTicked = shown.length > 0 && shown.every((p) => ticked.has(p.id));

  function set(ids: string[], on: boolean) {
    setSaved("");
    setTicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function saveThenClear(formData: FormData) {
    const result = await save(formData);
    if (!result) {
      const count = formData.getAll("propertyId").length;
      setSaved(`Saved ${count} ${count === 1 ? "property" : "properties"}.`);
      setTicked(new Set());
    }
    return result;
  }

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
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
            set(
              shown.map((p) => p.id),
              !allShownTicked,
            )
          }
          className={button("ghost", "sm")}
        >
          {allShownTicked ? "Untick these" : "Tick all shown"}
        </button>
      </div>

      <ActionForm action={saveThenClear} className="flex flex-col gap-3">
        <ul className={card("divide-y divide-black/5")}>
          {properties.map((p) => (
            <li key={p.id} hidden={!matches(p)}>
              <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  name="propertyId"
                  value={p.id}
                  checked={ticked.has(p.id)}
                  onChange={(e) => set([p.id], e.target.checked)}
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

        {/* Stays in reach at the foot of the screen however long the list. */}
        <div
          className={card(
            "sticky bottom-[calc(0.5rem+env(safe-area-inset-bottom))] flex flex-col gap-2 p-3 ring-1 ring-black/10",
          )}
        >
          <p className="text-sm text-zinc-600" aria-live="polite">
            {ticked.size > 0 ? `${ticked.size} ticked` : saved || "Tick the properties, then name their area."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-40 flex-1">
              <input
                name="area"
                list="area-names"
                maxLength={AREA_MAX}
                autoComplete="off"
                aria-label="Area"
                placeholder="Area, e.g. Sussex"
                className={inputCompact}
              />
              <datalist id="area-names">
                {areas.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </span>
            <PendingButton name="intent" value="set" disabled={ticked.size === 0} className={button("primary", "sm")}>
              Set area
            </PendingButton>
            <PendingButton name="intent" value="clear" disabled={ticked.size === 0} className={button("ghost", "sm")}>
              Remove area
            </PendingButton>
          </div>
        </div>
      </ActionForm>
    </div>
  );
}
