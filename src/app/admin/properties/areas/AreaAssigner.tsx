"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import type { ActionResult } from "@/lib/actionResult";
import { AREA_MAX } from "@/lib/areas.shared";
import { button, card, inputCompact } from "@/lib/ui";
import { PropertyTickList, TICK_FOOTER, type TickableProperty } from "../PropertyTickList";

// Find some properties, tick them, name their area.
export function AreaAssigner({
  properties,
  areas,
  save,
}: {
  properties: TickableProperty[];
  areas: string[];
  save: (formData: FormData) => Promise<ActionResult>;
}) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState("");

  function tick(ids: string[], on: boolean) {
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
    <ActionForm action={saveThenClear} className="flex flex-col gap-3">
      <PropertyTickList properties={properties} ticked={ticked} onTick={tick} />

      <div className={card(TICK_FOOTER)}>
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
  );
}
