// What is in a property's welcome pack, with each item's level, adding and
// removing. The same one for the office and for cleaners, and the same look as
// stock.

import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import { StockLevelIndicator } from "@/components/StockLevelIndicator";
import { StockLevelToggle } from "@/components/StockLevelToggle";
import type { ActionResult } from "@/lib/actionResult";
import { bandFromDb } from "@/lib/stock";
import { WELCOME_NAME_MAX } from "@/lib/welcomePack";
import { button, card, inputCompact } from "@/lib/ui";
import type { StockLevelBand } from "@prisma/client";

export function WelcomePackEditor({
  items,
  add,
  remove,
  setLevel,
  grid = false,
}: {
  items: { id: string; name: string; band: StockLevelBand }[];
  add: (formData: FormData) => Promise<ActionResult>;
  remove: (itemId: string) => Promise<void>;
  setLevel: (itemId: string, formData: FormData) => Promise<ActionResult>;
  // Several columns where there is room, as on the office's property page.
  grid?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 && (
        <ul className={grid ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-3" : "flex flex-col gap-2"}>
          {items.map((item) => (
            <li key={item.id} className={card("flex flex-col gap-2 p-3")}>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{item.name}</p>
                <div className="flex shrink-0 items-center gap-2">
                  <StockLevelIndicator band={bandFromDb(item.band)} compact />
                  <form action={remove.bind(null, item.id)}>
                    <PendingButton aria-label={`Remove ${item.name}`} className="px-1 text-xs text-zinc-400 hover:text-red-600">
                      ✕
                    </PendingButton>
                  </form>
                </div>
              </div>
              <StockLevelToggle action={setLevel.bind(null, item.id)} current={bandFromDb(item.band)} />
            </li>
          ))}
        </ul>
      )}

      <details className="group">
        <summary
          className={`${button("secondary", "sm")} inline-flex w-fit cursor-pointer list-none items-center [&::-webkit-details-marker]:hidden`}
        >
          + Add to the pack
        </summary>
        <ActionForm action={add} className={card("mt-3 flex flex-wrap items-end gap-3 p-4")}>
          <label className="flex min-w-40 flex-1 flex-col gap-1.5">
            <span className="text-sm font-medium">Item</span>
            <input name="name" required maxLength={WELCOME_NAME_MAX} placeholder="e.g. Bottle of wine" className={inputCompact} />
          </label>
          <PendingButton className={button("primary", "sm")}>Add</PendingButton>
        </ActionForm>
      </details>
    </div>
  );
}
