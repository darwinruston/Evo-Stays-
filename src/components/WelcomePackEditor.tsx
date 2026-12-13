// The list of what is in a property's welcome pack, with adding and removing.
// The same one for the office and for cleaners.

import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import type { ActionResult } from "@/lib/actionResult";
import { WELCOME_NAME_MAX, WELCOME_QUANTITY_MAX, welcomeLabel } from "@/lib/welcomePack";
import { button, card, inputCompact } from "@/lib/ui";

export function WelcomePackEditor({
  items,
  add,
  remove,
  grid = false,
}: {
  items: { id: string; name: string; quantity: number }[];
  add: (formData: FormData) => Promise<ActionResult>;
  remove: (itemId: string) => Promise<void>;
  // Several columns where there is room, as on the office's property page.
  grid?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 && (
        <ul className={grid ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-3" : "flex flex-col gap-2"}>
          {items.map((item) => (
            <li key={item.id} className={card("flex items-center justify-between gap-2 p-3")}>
              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{welcomeLabel(item)}</span>
              <form action={remove.bind(null, item.id)}>
                <PendingButton aria-label={`Remove ${item.name}`} className="px-2 py-1 text-xs text-zinc-400 hover:text-red-600">
                  ✕
                </PendingButton>
              </form>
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
          <label className="flex w-24 flex-col gap-1.5">
            <span className="text-sm font-medium">How many</span>
            <input name="quantity" type="number" min={1} max={WELCOME_QUANTITY_MAX} defaultValue={1} required className={inputCompact} />
          </label>
          <PendingButton className={button("primary", "sm")}>Add</PendingButton>
        </ActionForm>
      </details>
    </div>
  );
}
