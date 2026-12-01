"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import type { ActionResult } from "@/lib/actionResult";
import { button, card } from "@/lib/ui";
import { PropertyTickList, TICK_FOOTER, type TickableProperty } from "../PropertyTickList";

export function MyListPicker({
  properties,
  initial,
  save,
}: {
  properties: TickableProperty[];
  // The properties already in their list.
  initial: string[];
  save: (formData: FormData) => Promise<ActionResult>;
}) {
  const [ticked, setTicked] = useState(() => new Set(initial));

  function tick(ids: string[], on: boolean) {
    setTicked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  return (
    <ActionForm action={save} className="flex flex-col gap-3">
      <PropertyTickList properties={properties} ticked={ticked} onTick={tick} />

      <div className={card(TICK_FOOTER)}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-zinc-600" aria-live="polite">
            {ticked.size} in your list
          </p>
          <PendingButton
            // With nothing ticked there is only something to save if a list is being emptied.
            disabled={ticked.size === 0 && initial.length === 0}
            className={button("primary", "sm")}
          >
            Save my list
          </PendingButton>
        </div>
      </div>
    </ActionForm>
  );
}
