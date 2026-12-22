import { PendingButton } from "@/components/PendingButton";
import type { ActionResult } from "@/lib/actionResult";
import { ActionForm } from "@/components/ActionForm";
import { parseAccessCodes, parseAccessOptions } from "@/lib/accessOptions";
import { AccessFields, type KeynestChoices } from "@/components/AccessFields";
import { PROPERTY_TYPE_LABELS } from "@/lib/accessOptions";
import { MANAGEMENT_HINTS, MANAGEMENT_TYPES, managementLabel } from "@/lib/safetyChecks";
import { button, inputCompact, formColumns } from "@/lib/ui";
import { AREA_MAX } from "@/lib/areas.shared";

type PropertyFields = {
  id: string;
  clientId: string;
  name: string | null;
  nickname: string | null;
  address: string;
  area: string | null;
  type: string;
  management: string;
  bedrooms: number | null;
  bathrooms: number | null;
  maxOccupancy: number | null;
  sofaBedSleeps: number | null;
  checkInTime: string | null;
  accessOptions: unknown;
  accessCodes: unknown;
  accessNotes: string | null;
  notes: string | null;
  laundryFacilityId?: string | null;
  keynestKeyId?: string | null;
};

// Shared between create and edit. On edit the client can't be changed --
// moving a property between portfolios would silently move its cleaning
// history too, so that stays a deliberate, separate thing to build if ever
// needed.
export function PropertyForm({
  action,
  property,
  clients,
  defaultClientId,
  submitLabel,
  showPhotos = false,
  linenCompanies = [],
  areas = [],
  keynest,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  property?: PropertyFields;
  clients: { id: string; name: string }[];
  defaultClientId?: string;
  submitLabel: string;
  showPhotos?: boolean;
  // The laundry/linen companies that could supply this property. Empty (or
  // laundry switched off for the company) hides the choice altogether.
  linenCompanies?: { id: string; name: string }[];
  // The areas already in use, offered as the name is typed.
  areas?: string[];
  // The company's KeyNest keys, for linking one to this property.
  keynest?: KeynestChoices;
}) {
  const selected = parseAccessOptions(property?.accessOptions);

  return (
    <ActionForm action={action} className={formColumns}>
      {property ? (
        <input type="hidden" name="clientId" value={property.clientId} />
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="clientId" className="text-sm font-medium">
            Client
          </label>
          <select
            id="clientId"
            name="clientId"
            required
            defaultValue={defaultClientId ?? ""}
            className={inputCompact}
          >
            <option value="" disabled>
              Select a client…
            </option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="name" className="text-sm font-medium">
          Listing name
        </label>
        <input
          id="name"
          name="name"
          defaultValue={property?.name ?? ""}
          placeholder="Riverside Loft"
          className={inputCompact}
        />
        <p className="text-xs text-zinc-500">Optional, falls back to the address.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="nickname" className="text-sm font-medium">
          Nickname
        </label>
        <input
          id="nickname"
          name="nickname"
          defaultValue={property?.nickname ?? ""}
          placeholder="The Blue House"
          className={inputCompact}
        />
        <p className="text-xs text-zinc-500">
          Optional: a short internal name for staff and cleaners. Takes over from the listing name
          everywhere it&apos;s shown, including on clean tasks, without changing the listing name
          itself.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="address" className="text-sm font-medium">
          Address
        </label>
        <input
          id="address"
          name="address"
          required
          defaultValue={property?.address ?? ""}
          className={inputCompact}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="area" className="text-sm font-medium">
          Area
        </label>
        <input
          id="area"
          name="area"
          list="area-names"
          maxLength={AREA_MAX}
          autoComplete="off"
          defaultValue={property?.area ?? ""}
          placeholder="e.g. Sussex"
          className={inputCompact}
        />
        <datalist id="area-names">
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <p className="text-xs text-zinc-500">Optional: the patch it is in, so the team can show only the areas they look after.</p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="type" className="text-sm font-medium">
          Type
        </label>
        <select
          id="type"
          name="type"
          defaultValue={property?.type ?? "APARTMENT"}
          className={inputCompact}
        >
          {Object.entries(PROPERTY_TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="management" className="text-sm font-medium">
          How is it managed?
        </label>
        <select
          id="management"
          name="management"
          defaultValue={property?.management ?? "SHORT_LET"}
          className={inputCompact}
        >
          {MANAGEMENT_TYPES.map((value) => (
            <option key={value} value={value}>
              {managementLabel(value)}: {MANAGEMENT_HINTS[value]}
            </option>
          ))}
        </select>
        <p className="text-xs text-zinc-500">
          This decides which health and safety checks the property gets. You can change it later.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="bedrooms" className="text-sm font-medium">
            Bedrooms
          </label>
          <input
            id="bedrooms"
            name="bedrooms"
            type="number"
            min={0}
            defaultValue={property?.bedrooms ?? ""}
            className={inputCompact}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="bathrooms" className="text-sm font-medium">
            Bathrooms
          </label>
          <input
            id="bathrooms"
            name="bathrooms"
            type="number"
            min={0}
            defaultValue={property?.bathrooms ?? ""}
            className={inputCompact}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="maxOccupancy" className="text-sm font-medium">
            Sleeps
          </label>
          <input
            id="maxOccupancy"
            name="maxOccupancy"
            type="number"
            min={0}
            defaultValue={property?.maxOccupancy ?? ""}
            className={inputCompact}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="sofaBedSleeps" className="text-sm font-medium">
          Sofa bed sleeps
        </label>
        <input
          id="sofaBedSleeps"
          name="sofaBedSleeps"
          type="number"
          min={0}
          defaultValue={property?.sofaBedSleeps ?? ""}
          placeholder="e.g. 2"
          className={`${inputCompact} max-w-32`}
        />
        <p className="text-xs text-zinc-500">
          Extra guests the sofa bed itself sleeps, already included in the Sleeps total above. Leave
          blank if there&apos;s no sofa bed. A cleaning task flags the sofa bed for prep whenever a
          booking&apos;s guest count is higher than what the bedrooms alone would sleep.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="checkInTime" className="text-sm font-medium">
          Guest check-in time
        </label>
        <input
          id="checkInTime"
          name="checkInTime"
          type="time"
          defaultValue={property?.checkInTime ?? ""}
          className={`${inputCompact} max-w-32`}
        />
        <p className="text-xs text-zinc-500">
          The listing&apos;s usual check-in time. Used as the &ldquo;finish by&rdquo; deadline on a
          same-day turnover whenever the booking itself doesn&apos;t say what time guests arrive.
          Leave blank if it varies.
        </p>
      </div>

      <div className="lg:col-span-2">
        <AccessFields
          selected={selected}
          codes={parseAccessCodes(property?.accessCodes)}
          keynest={keynest}
          keynestKeyId={property?.keynestKeyId}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="accessNotes" className="text-sm font-medium">
          Access notes
        </label>
        <textarea
          id="accessNotes"
          name="accessNotes"
          rows={3}
          defaultValue={property?.accessNotes ?? ""}
          placeholder="Where the key safe is, parking, bin day: whatever the cleaner needs on site."
          className={inputCompact}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="notes" className="text-sm font-medium">
          Notes
        </label>
        <textarea
          id="notes"
          name="notes"
          rows={3}
          defaultValue={property?.notes ?? ""}
          className={inputCompact}
        />
      </div>

      {showPhotos && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="photos" className="text-sm font-medium">
            Photos
          </label>
          <input
            id="photos"
            name="photos"
            type="file"
            accept="image/*"
            multiple
            className="text-sm text-zinc-600 file:mr-3 file:rounded-md file:border-0 file:bg-black/[0.06] file:px-3 file:py-1.5 file:text-sm file:font-medium"
          />
          <p className="text-xs text-zinc-500">The first one becomes the cover photo.</p>
        </div>
      )}

      {linenCompanies.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="laundryFacilityId" className="text-sm font-medium">
            Linen company
          </label>
          <select
            id="laundryFacilityId"
            name="laundryFacilityId"
            defaultValue={property?.laundryFacilityId ?? ""}
            className={inputCompact}
          >
            <option value="">None</option>
            {linenCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-zinc-500">
            The company that delivers and collects linen here. They&apos;re told when the cleaner arrives so the linen
            is there in time.
          </p>
        </div>
      )}

      <div className="lg:col-span-2">
        <PendingButton className={button("primary", "sm")}>
          {submitLabel}
        </PendingButton>
      </div>
    </ActionForm>
  );
}
