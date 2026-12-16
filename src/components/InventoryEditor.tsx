import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { PendingButton } from "@/components/PendingButton";
import { InfoTooltip } from "@/components/InfoTooltip";
import { INVENTORY_NAME_MAX, INVENTORY_QUANTITY_MAX, INVENTORY_ROOMS, shortBy, type InventoryItem } from "@/lib/inventory";
import { button, card, columnsGrid, inputCompact } from "@/lib/ui";
import { formatDateOnly } from "@/lib/dateOnly";
import type { ActionResult } from "@/lib/actionResult";

type Action = (formData: FormData) => Promise<ActionResult>;

function ItemRow({ item }: { item: InventoryItem }) {
  const short = shortBy(item);
  return (
    <li className="flex items-center gap-2 py-1.5">
      <span className="min-w-0 flex-1 text-sm text-zinc-700 [overflow-wrap:anywhere]">
        {item.name}
        {short > 0 && <span className="ml-2 whitespace-nowrap text-xs font-medium text-amber-700">{short} short</span>}
      </span>
      <div className="w-16 shrink-0">
        <input
          type="number"
          inputMode="numeric"
          name={`need.${item.ref}`}
          min={0}
          max={INVENTORY_QUANTITY_MAX}
          defaultValue={item.need}
          aria-label={`How many ${item.name} there should be`}
          className={`${inputCompact} text-center text-zinc-500`}
        />
      </div>
      <div className="w-16 shrink-0">
        <input
          type="number"
          inputMode="numeric"
          name={`have.${item.ref}`}
          min={0}
          max={INVENTORY_QUANTITY_MAX}
          defaultValue={item.have ?? ""}
          placeholder="-"
          aria-label={`How many ${item.name} are there`}
          className={`${inputCompact} text-center ${short > 0 ? "border-amber-500" : ""}`}
        />
      </div>
      {item.need > 0 ? (
        <PendingButton
          name="remove"
          value={item.ref}
          formNoValidate
          aria-label={`Remove ${item.name}`}
          title="Remove from this property"
          className="h-8 w-8 shrink-0 rounded-md text-zinc-400 hover:bg-black/5 hover:text-red-600"
        >
          ✕
        </PendingButton>
      ) : (
        <PendingButton
          name="restore"
          value={item.ref}
          formNoValidate
          className="shrink-0 rounded-md px-1 text-xs font-medium text-teal-800 underline underline-offset-2"
        >
          Put back
        </PendingButton>
      )}
    </li>
  );
}

function ColumnLabels() {
  return (
    <div className="flex gap-2 text-xs text-zinc-500">
      <span className="flex-1" />
      <span className="w-16 text-center">Should be</span>
      <span className="w-16 text-center">There</span>
      <span className="w-8" />
    </div>
  );
}

// The heading both views share: how far the count has got, and a button.
function InventoryHeading({ items, children }: { items: InventoryItem[]; children?: React.ReactNode }) {
  const kept = items.filter((i) => i.need > 0);
  const counted = kept.filter((i) => i.have !== null);
  const shortItems = kept.filter((i) => shortBy(i) > 0).length;
  const lastCounted = counted.reduce<Date | null>(
    (latest, i) => (i.countedAt && (!latest || i.countedAt > latest) ? i.countedAt : latest),
    null,
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium">Inventory</h2>
        {children}
      </div>
      <p className="mt-1 text-sm text-zinc-600">
        {counted.length} of {kept.length} counted
        {shortItems > 0 && `, ${shortItems} short`}
        {lastCounted && `. Last counted ${formatDateOnly(lastCounted)}`}
      </p>
    </div>
  );
}

const roomsOf = (items: InventoryItem[]) => INVENTORY_ROOMS.filter((room) => items.some((i) => i.room === room));

// The overview: what should be there and what was counted, to read at a glance.
export function InventoryView({
  items,
  editHref,
  justSaved,
}: {
  items: InventoryItem[];
  editHref: string;
  justSaved: boolean;
}) {
  const kept = items.filter((i) => i.need > 0);
  const short = kept.filter((i) => shortBy(i) > 0);

  return (
    <div className="flex flex-col gap-6">
      <InventoryHeading items={items}>
        <Link href={editHref} className={button("primary", "sm")}>
          Edit
        </Link>
      </InventoryHeading>

      {justSaved && (
        <p role="status" className="-mt-3 text-sm font-medium text-green-700">
          Inventory saved.
        </p>
      )}

      {short.length > 0 && (
        <section className={card("flex flex-col gap-1.5 p-4")}>
          <h3 className="text-sm font-medium text-amber-700">Short</h3>
          <ul className="flex flex-col gap-1 text-sm text-zinc-700">
            {short.map((item) => (
              <li key={item.ref}>
                {item.name}: {shortBy(item)} short ({item.have} of {item.need})
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={columnsGrid}>
        {roomsOf(kept).map((room) => (
          <section key={room} className={card("flex flex-col gap-1 p-4")}>
            <h3 className="text-sm font-medium">{room}</h3>
            <div className="flex gap-2 text-xs text-zinc-500">
              <span className="flex-1" />
              <span className="w-16 text-center">Should be</span>
              <span className="w-12 text-center">There</span>
            </div>
            <ul className="flex flex-col divide-y divide-black/5">
              {kept
                .filter((i) => i.room === room)
                .map((item) => (
                  <li key={item.ref} className="flex items-center gap-2 py-1.5 text-sm text-zinc-700">
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.name}</span>
                    <span className="w-16 shrink-0 text-center text-zinc-500">{item.need}</span>
                    <span
                      className={`w-12 shrink-0 text-center ${shortBy(item) > 0 ? "font-semibold text-amber-700" : ""}`}
                    >
                      {item.have ?? "-"}
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export function InventoryEditor({
  items,
  guests,
  save,
  add,
}: {
  items: InventoryItem[];
  guests: number;
  save: Action;
  add: Action;
}) {
  const kept = items.filter((i) => i.need > 0);
  const notKept = items.filter((i) => i.need === 0);
  const rooms = roomsOf(kept);

  return (
    <div className="flex flex-col gap-6">
      <InventoryHeading items={items}>
        <div className="flex items-center gap-2">
          <InfoTooltip
            text={`Starts as a standard list for a short let that sleeps ${guests}. Change "Should be" to suit this property, and press ✕ to remove something it does not keep. Put what you count under "There": anything below what it should be is marked as short. Save takes you back to the overview.`}
          />
          <a href="#add-item" className={button("secondary", "sm")}>
            Add an item
          </a>
        </div>
      </InventoryHeading>

      <ActionForm action={save} className="flex flex-col gap-4">
        {/* Pressing Enter in a box presses the first button in the form: this
            one, so that it saves rather than removing the first item. */}
        <button type="submit" name="done" value="1" tabIndex={-1} aria-hidden="true" className="sr-only">
          Save
        </button>
        <div className={columnsGrid}>
          {rooms.map((room) => (
            <section key={room} className={card("flex flex-col gap-1 p-4")}>
              <h3 className="text-sm font-medium">{room}</h3>
              <ColumnLabels />
              <ul className="flex flex-col divide-y divide-black/5">
                {kept
                  .filter((i) => i.room === room)
                  .map((item) => (
                    <ItemRow key={item.ref} item={item} />
                  ))}
              </ul>
            </section>
          ))}
        </div>

        {notKept.length > 0 && (
          <details className={card("p-4")}>
            <summary className="cursor-pointer text-sm font-medium text-zinc-500">Not kept here ({notKept.length})</summary>
            <div className="mt-2 max-w-md">
              <ColumnLabels />
              <ul className="flex flex-col divide-y divide-black/5">
                {notKept.map((item) => (
                  <ItemRow key={item.ref} item={item} />
                ))}
              </ul>
            </div>
          </details>
        )}

        {/* Stays in reach on a long list. */}
        <div className="sticky bottom-0 z-[5] -mx-1 flex flex-wrap items-center gap-2 border-t border-black/5 bg-background px-1 py-3">
          <PendingButton name="done" value="1" className={button("primary", "md")}>
            Save
          </PendingButton>
          <PendingButton name="fill" value="1" className={button("secondary", "md")}>
            Mark the rest as all there
          </PendingButton>
        </div>
      </ActionForm>

      <section id="add-item" className={card("flex scroll-mt-24 flex-col gap-3 p-4")}>
        <h3 className="text-sm font-medium">Add something else</h3>
        <ActionForm action={add} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-zinc-500">
            Item
            <input name="name" required maxLength={INVENTORY_NAME_MAX} className={inputCompact} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            Section
            <select name="room" defaultValue="Other" className={inputCompact}>
              {INVENTORY_ROOMS.map((room) => (
                <option key={room}>{room}</option>
              ))}
            </select>
          </label>
          <label className="flex w-20 flex-col gap-1 text-xs text-zinc-500">
            How many
            <input type="number" name="need" min={1} max={INVENTORY_QUANTITY_MAX} defaultValue={1} className={inputCompact} />
          </label>
          <PendingButton className={button("secondary", "sm")}>Add</PendingButton>
        </ActionForm>
      </section>
    </div>
  );
}
